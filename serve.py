"""Local server for the Degree Planner.

* serves the folder with no-store headers (so edits never need a hard refresh)
* POST /refresh      -> re-scrape the whole term into sections_<term>.json
* GET  /api/sections -> live seats for a handful of courses, straight from the
                       AUS Banner public class search
"""
import concurrent.futures
import html
import http.server
import json
import os
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = 8765

BASE = "https://register.aus.edu/StudentRegistrationSsb/ssb"
HEADERS = {
    "User-Agent": "AUS-Schedule-Builder/1.0 (student timetable planner; reads public class search)",
    "X-Requested-With": "XMLHttpRequest",
    "Accept": "application/json, text/javascript, */*; q=0.01",
}
DAY_KEYS = [("sunday", 0), ("monday", 1), ("tuesday", 2), ("wednesday", 3),
            ("thursday", 4), ("friday", 5), ("saturday", 6)]

CACHE_TTL = 300.0
SESSION_TTL = 240.0
WARM_TERM = "202720"   # index built in the background at startup
_lock = threading.Lock()
_cache = {}
_session = {"s": None, "at": 0.0, "term": None}


def _session_for(term):
    import requests
    now = time.time()
    if _session["s"] is not None and _session["term"] == term and now - _session["at"] < SESSION_TTL:
        return _session["s"]
    s = requests.Session()
    s.headers.update(HEADERS)
    s.get(f"{BASE}/term/termSelection?mode=courseSearch", timeout=20)
    r = s.post(f"{BASE}/term/search?mode=courseSearch",
               data={"dataType": "json", "term": term}, timeout=20)
    r.raise_for_status()
    _session.update({"s": s, "at": now, "term": term})
    return s


def _hhmm(v):
    if v is None:
        return None
    s = str(v).strip()
    if not s or not s.isdigit():
        return None
    s = s.zfill(4)
    h, m = int(s[:2]), int(s[2:])
    if h > 23 or m > 59:
        return None
    return h * 60 + m


def _clean(v):
    return html.unescape(str(v)).strip() if v is not None else ""


def _parse(sec):
    fac = [f for f in (sec.get("faculty") or []) if f]
    primary = next((f for f in fac if f.get("primaryIndicator")), fac[0] if fac else None)
    inst = _clean((primary or {}).get("displayName")) or "Staff"
    meets = []
    for m in sec.get("meetingsFaculty") or []:
        t = m.get("meetingTime") or {}
        days = [idx for key, idx in DAY_KEYS if t.get(key)]
        b, e = _hhmm(t.get("beginTime")), _hhmm(t.get("endTime"))
        if not days or b is None or e is None:
            continue
        meets.append({
            "d": days, "b": b, "e": e,
            "room": _clean(t.get("room")),
            "bldg": _clean(t.get("building")) or _clean(t.get("buildingDescription")),
            "bldgLong": _clean(t.get("buildingDescription")),
            "type": _clean(t.get("meetingTypeDescription") or "Class"),
        })
    return {
        "crn": sec.get("courseReferenceNumber"),
        "s": sec.get("subject"),
        "n": sec.get("courseNumber"),
        "t": _clean(sec.get("courseTitle")),
        "seq": sec.get("sequenceNumber"),
        "cr": sec.get("creditHourLow") or sec.get("creditHours"),
        "inst": inst,
        "open": bool(sec.get("openSection")),
        "enr": sec.get("enrollment"),
        "cap": sec.get("maximumEnrollment"),
        "meet": meets,
    }


_term_cache = {}
_term_lock = threading.Lock()


def _page(term, offset, size=500):
    """One page of results, on its own session (sessions are not thread-safe)."""
    import requests
    sess = requests.Session()
    sess.headers.update(HEADERS)
    sess.get(f"{BASE}/term/termSelection?mode=courseSearch", timeout=25)
    sess.post(f"{BASE}/term/search?mode=courseSearch",
              data={"dataType": "json", "term": term}, timeout=25)
    r = sess.get(f"{BASE}/searchResults/searchResults", params={
        "txt_term": term, "pageOffset": offset, "pageMaxSize": size,
        "sortColumn": "subjectDescription", "sortDirection": "asc",
    }, timeout=60)
    r.raise_for_status()
    return r.json()


def _scrape_term(term):
    """Every section of one term, indexed by course code.

    Banner caps a page at 500 rows and each page takes several seconds, so the
    pages are fetched in parallel — four sessions at once instead of four in a
    row. One unfiltered pass is the only reliable primitive: Banner caches the
    search criteria per session and ignores new ones after the first query.
    """
    # fire the first four pages together instead of one after another
    chunks = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futs = {pool.submit(_page, term, off): off for off in (0, 500, 1000, 1500)}
        for fut in concurrent.futures.as_completed(futs):
            off = futs[fut]
            try:
                j = fut.result()
            except Exception:
                continue
            chunks[off] = j.get("data") or []
    rows = []
    total = 0
    for off in sorted(chunks):
        rows.extend(chunks[off])
        if chunks[off]:
            total = max(total, off + len(chunks[off]))
    # a fifth page only if the term somehow outgrew four
    if total and total >= 2000 and chunks.get(1500) and len(chunks[1500]) >= 500:
        rows.extend(_page(term, 2000).get("data") or [])
    index = {}
    for x in rows:
        sec = _parse(x)
        index.setdefault(f"{sec['s']} {sec['n']}".strip(), []).append(sec)
    for k in index:
        index[k].sort(key=lambda x: str(x.get("seq") or ""))
    return index


_building = set()


def _rebuild(term):
    try:
        index = {}
        for attempt in (0, 1):
            try:
                index = _scrape_term(term)
            except Exception:
                index = {}
            if index:
                break
            _session["s"] = None
        if index:
            _term_cache[term] = (time.time(), index)
    finally:
        _building.discard(term)


def _ensure_term(term, max_age):
    """Term index. A stale index is served at once and rebuilt in the background."""
    now = time.time()
    hit = _term_cache.get(term)
    if hit and now - hit[0] <= max_age:
        return hit[1], hit[0], True
    if hit:
        if term not in _building:
            _building.add(term)
            threading.Thread(target=_rebuild, args=(term,), daemon=True).start()
        return hit[1], hit[0], True
    with _term_lock:           # one rebuild at a time; late callers wait, never duplicate
        hit = _term_cache.get(term)
        if hit:
            return hit[1], hit[0], True
        _rebuild(term)
        hit = _term_cache.get(term) or (time.time(), {})
        return hit[1], hit[0], False


# ------------------------------------------------------------------ alerts
ALERTS = os.path.join(ROOT, "alerts.json")
MAILCFG = os.path.join(ROOT, "alerts_config.json")
_alerts_lock = threading.Lock()


def _load_alerts():
    try:
        with open(ALERTS, encoding="utf-8") as f:
            d = json.load(f)
    except Exception:
        d = {}
    d.setdefault("email", "")
    d.setdefault("interval", 600)
    d.setdefault("watches", [])
    d.setdefault("state", {})
    d.setdefault("lastCheck", "")
    return d


def _save_alerts(d):
    try:
        with open(ALERTS, "w", encoding="utf-8") as f:
            json.dump(d, f, indent=1)
    except Exception:
        pass


def send_mail(subject, body):
    """SMTP when alerts_config.json exists, otherwise append to alerts.log."""
    try:
        with open(MAILCFG, encoding="utf-8") as f:
            cfg = json.load(f)
    except Exception:
        cfg = None
    with open(os.path.join(ROOT, "alerts.log"), "a", encoding="utf-8") as log:
        log.write(time.strftime("%Y-%m-%d %H:%M:%S ") + subject + " | " + " / ".join(body.splitlines()) + "\n")
    if not cfg:
        return {"sent": False, "reason": "no alerts_config.json"}
    try:
        import smtplib
        from email.message import EmailMessage
        msg = EmailMessage()
        msg["From"] = cfg.get("from") or cfg["user"]
        msg["To"] = cfg["to"]
        msg["Subject"] = subject
        msg.set_content(body)
        with smtplib.SMTP(cfg.get("host", "smtp.gmail.com"), int(cfg.get("port", 587)), timeout=25) as sess:
            sess.starttls()
            sess.login(cfg["user"], cfg["password"])
            sess.send_message(msg)
        return {"sent": True}
    except Exception as exc:
        return {"sent": False, "reason": str(exc)[:160]}


def _fetch_subject_live(term, subject):
    """Sections of one subject, read live on a fresh session.

    Banner caches the search criteria per session, so a fresh session is the only
    reliable way to filter. Three small requests per subject is far lighter than
    re-reading the whole term (1,500 sections) on every check.
    """
    import requests
    sess = requests.Session()
    sess.headers.update(HEADERS)
    sess.get(f"{BASE}/term/termSelection?mode=courseSearch", timeout=20)
    sess.post(f"{BASE}/term/search?mode=courseSearch",
              data={"dataType": "json", "term": term}, timeout=20)
    r = sess.get(f"{BASE}/searchResults/searchResults", params={
        "txt_term": term, "txt_subject": subject, "pageOffset": 0, "pageMaxSize": 200,
        "sortColumn": "subjectDescription", "sortDirection": "asc",
    }, timeout=35)
    r.raise_for_status()
    out = {}
    for x in (r.json().get("data") or []):
        sec = _parse(x)
        out.setdefault(f"{sec['s']} {sec['n']}".strip(), []).append(sec)
    return out


def check_watches(force=False):
    d = _load_alerts()
    if not d["watches"]:
        return {"checked": 0, "alerts": []}
    by_term = {}
    for w in d["watches"]:
        by_term.setdefault(w["term"], set()).add(w["code"].split(" ")[0])
    live = {}
    for term, subjects in by_term.items():
        for subj in subjects:
            try:
                live[(term, subj)] = _fetch_subject_live(term, subj)
            except Exception:
                live[(term, subj)] = {}
    fired = []
    for w in d["watches"]:
        pool = live.get((w["term"], w["code"].split(" ")[0]), {})
        secs = pool.get(w["code"], [])
        sec = next((x for x in secs if str(x.get("crn")) == str(w["crn"])), None)
        if not sec:
            continue
        seats = None if sec.get("cap") is None else max(0, (sec.get("cap") or 0) - (sec.get("enr") or 0))
        open_now = (seats is None) or (seats > 0 and sec.get("open") is not False)
        was = d["state"].get(str(w["crn"]))
        if open_now and was != "open":
            fired.append({"code": w["code"], "crn": w["crn"], "seq": sec.get("seq"), "seats": seats})
        d["state"][str(w["crn"])] = "open" if open_now else "closed"
    if fired:
        lines = [
            "%s section %s (CRN %s) now has %s seat(s)." % (
                f["code"], f["seq"], f["crn"],
                "an unknown number of" if f["seats"] is None else f["seats"])
            for f in fired
        ]
        send_mail("[AUS planner] seat open: " + ", ".join(f["code"] for f in fired),
                  "\n".join(lines) + "\n\nOpen the planner: http://127.0.0.1:8765/?tab=reg")
    d["lastCheck"] = time.strftime("%H:%M:%S")
    with _alerts_lock:
        _save_alerts(d)
    return {"checked": len(d["watches"]), "alerts": fired}


def watch_loop():
    while True:
        try:
            d = _load_alerts()
        except Exception:
            d = {}
        time.sleep(max(120, int(d.get("interval") or 600)))
        try:
            check_watches()
        except Exception:
            pass


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.rstrip("/") == "/api/sections":
            return self.api_sections(parsed)
        if parsed.path.rstrip("/") == "/api/professors":
            return self.api_professors(parsed)
        if parsed.path.rstrip("/") == "/api/alerts":
            return self.api_alerts(parsed)
        return super().do_GET()

    def api_sections(self, parsed):
        q = urllib.parse.parse_qs(parsed.query)
        term = (q.get("term") or [""])[0].strip()
        codes = [c.strip() for c in (q.get("codes") or [""])[0].split(",") if c.strip()]
        fresh = (q.get("fresh") or [""])[0] == "1"
        if not term or not codes:
            return self._json({"ok": False, "error": "term and codes are required"}, 400)
        codes = codes[:30]
        started = time.time()
        try:
            index, at, cached = _ensure_term(term, 0 if fresh else CACHE_TTL)
        except Exception as exc:                                  # noqa: BLE001
            return self._json({"ok": False, "error": str(exc)[:200]}, 502)
        out = {code: {"sections": index.get(code, [])} for code in codes}
        catalog = None
        if (q.get("all") or [""])[0] == "1":
            # a compact map for the suggestion engine: sections, open sections, seats
            catalog = {}
            for code, secs in index.items():
                open_n = sum(1 for x in secs if x.get("cap") is None or
                             (x.get("enr") is not None and x["enr"] < x["cap"] and x.get("open") is not False))
                seats = sum(max(0, (x.get("cap") or 0) - (x.get("enr") or 0)) for x in secs if x.get("cap") is not None)
                catalog[code] = [len(secs), open_n, seats]
        if not index:
            return self._json({"ok": False, "error": "Banner returned no sections"}, 502)
        return self._json({
            "ok": True,
            "term": term,
            "fetchedAt": time.strftime("%H:%M:%S", time.localtime(at)),
            "age": int(max(0, time.time() - at)),
            "builtAt": at,
            "cached": cached,
            "ms": int((time.time() - started) * 1000),
            "total": sum(len(v) for v in index.values()),
            "sections": out,
            **({"catalog": catalog} if catalog is not None else {}),
        })

    def api_professors(self, parsed):
        q = urllib.parse.parse_qs(parsed.query)
        term = (q.get("term") or [""])[0].strip()
        needle = (q.get("q") or [""])[0].strip().lower()
        if not term:
            return self._json({"ok": False, "error": "term is required"}, 400)
        try:
            index, at, cached = _ensure_term(term, CACHE_TTL)
        except Exception as exc:
            return self._json({"ok": False, "error": str(exc)[:200]}, 502)
        people = {}
        for code, secs in index.items():
            for sec in secs:
                inst = (sec.get("inst") or "").strip()
                if not inst or inst.lower() == "staff":
                    continue
                if needle and needle not in inst.lower():
                    continue
                people.setdefault(inst, []).append({
                    "code": code, "seq": sec.get("seq"), "crn": sec.get("crn"),
                    "meet": sec.get("meet") or [], "cap": sec.get("cap"),
                    "enr": sec.get("enr"), "open": sec.get("open"),
                    "title": sec.get("t"),
                })
        rows = [{"name": k, "sections": v} for k, v in sorted(people.items())][:40]
        return self._json({"ok": True, "term": term, "found": len(people), "professors": rows})

    def api_alerts(self, parsed):
        q = urllib.parse.parse_qs(parsed.query)
        action = (q.get("action") or ["get"])[0]
        d = _load_alerts()
        if action == "get":
            return self._json({"ok": True, "email": d["email"], "interval": d["interval"],
                               "watches": d["watches"], "lastCheck": d["lastCheck"],
                               "mailConfigured": os.path.exists(MAILCFG)})
        if action == "check":
            return self._json({"ok": True, **check_watches(force=True)})
        if action == "test":
            if not os.path.exists(MAILCFG):
                return self._json({"ok": False, "error": "alerts_config.json is missing"}, 400)
            res = send_mail("[AUS planner] test email", "If you can read this, seat alerts reach this address.")
            return self._json(dict(ok=res.get("sent", False), **res))
        if action == "set":
            body = q.get("email", [None])[0]
            if body is not None:
                d["email"] = body.strip()
            iv = (q.get("interval") or [None])[0]
            if iv:
                try:
                    d["interval"] = max(120, min(3600, int(iv)))
                except Exception:
                    pass
            _save_alerts(d)
            return self._json({"ok": True, "email": d["email"], "interval": d["interval"]})
        if action == "watch":
            term = (q.get("term") or [""])[0]
            code = (q.get("code") or [""])[0]
            crn = (q.get("crn") or [""])[0]
            seq = (q.get("seq") or [""])[0]
            if not (term and code and crn):
                return self._json({"ok": False, "error": "term, code and crn are required"}, 400)
            if not any(w["crn"] == crn and w["term"] == term for w in d["watches"]):
                d["watches"].append({"term": term, "code": code, "crn": crn, "seq": seq})
            _save_alerts(d)
            return self._json({"ok": True, "watches": d["watches"]})
        if action == "unwatch":
            crn = (q.get("crn") or [""])[0]
            d["watches"] = [w for w in d["watches"] if str(w["crn"]) != str(crn)]
            d["state"].pop(str(crn), None)
            _save_alerts(d)
            return self._json({"ok": True, "watches": d["watches"]})
        return self._json({"ok": False, "error": "unknown action"}, 400)

    def do_POST(self):
        if self.path.split("?")[0].rstrip("/") != "/refresh":
            self.send_error(404)
            return
        started = time.time()
        try:
            r = subprocess.run([sys.executable, "fetch_sections.py"], cwd=ROOT,
                               capture_output=True, text=True, timeout=300)
            ok = r.returncode == 0
            payload = {
                "ok": ok,
                "seconds": round(time.time() - started, 1),
                "log": [l for l in (r.stdout or "").strip().splitlines() if l][-4:],
                "error": (r.stderr or "").strip()[-400:],
            }
        except Exception as exc:
            payload = {"ok": False, "error": str(exc)}
        self._json(payload, 200 if payload.get("ok") else 500)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    os.chdir(ROOT)
    Handler.extensions_map.update({".js": "text/javascript", ".json": "application/json"})
    threading.Thread(target=lambda: _ensure_term(WARM_TERM, -1), daemon=True).start()
    threading.Thread(target=watch_loop, daemon=True).start()
    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler) as httpd:
        print(f"Degree Planner on http://127.0.0.1:{PORT}/  (warming {WARM_TERM} in the background)")
        httpd.serve_forever()
