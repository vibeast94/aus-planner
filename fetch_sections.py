"""Pull one term's class sections from AUS Banner's public class search.

The Banner Self-Service "Look Up Classes" page is public; only registration
needs a login. This reads the same JSON the page reads, once, in a handful of
requests, and writes sections.json for the schedule builder.

    python fetch_sections.py            # current registration term
    python fetch_sections.py 202720     # explicit term code

Deliberately polite: one session, ~4-8 requests, 0.6 s apart, identifying
user agent. It does not poll, does not touch seats in real time, and never
logs in - so it stays clear of the "no seat monitoring / no automated
registration" rule on the registration page.
"""

import datetime as dt
import html
import json
import os
import sys
import time

import requests

BASE = "https://register.aus.edu/StudentRegistrationSsb/ssb"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "sections.json")
OUT_TERM = lambda term: os.path.join(HERE, f"sections_{term}.json")
PAGE = 500
PAUSE = 0.6
HEADERS = {
    "User-Agent": "AUS-Schedule-Builder/1.0 (student timetable planner; reads public class search once)",
    "X-Requested-With": "XMLHttpRequest",
    "Accept": "application/json, text/javascript, */*; q=0.01",
}
DAY_KEYS = [("sunday", 0), ("monday", 1), ("tuesday", 2), ("wednesday", 3),
            ("thursday", 4), ("friday", 5), ("saturday", 6)]


def log(msg):
    print(msg, flush=True)


def open_session(term):
    s = requests.Session()
    s.headers.update(HEADERS)
    s.get(f"{BASE}/term/termSelection?mode=courseSearch", timeout=30)
    r = s.post(f"{BASE}/term/search?mode=courseSearch",
               data={"dataType": "json", "term": term}, timeout=30)
    r.raise_for_status()
    return s


def current_term():
    s = requests.Session()
    s.headers.update(HEADERS)
    s.get(f"{BASE}/term/termSelection?mode=courseSearch", timeout=30)
    r = s.get(f"{BASE}/classSearch/getTerms",
              params={"searchTerm": "", "offset": 1, "max": 6}, timeout=30)
    for t in r.json():
        if "View Only" not in t["description"]:
            s.close()
            return t["code"], t["description"]
    raise SystemExit("no open registration term found")


def search_page(s, term, offset):
    r = s.get(f"{BASE}/searchResults/searchResults", params={
        "txt_term": term, "pageOffset": offset, "pageMaxSize": PAGE,
        "sortColumn": "subjectDescription", "sortDirection": "asc",
    }, timeout=90)
    r.raise_for_status()
    return r.json()


def hhmm(v):
    """'1100' -> 660 minutes. Tolerates '800' and nulls."""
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


def clean(v):
    """Banner HTML-escapes some names and titles (O&#39;Brien) - decode once."""
    return html.unescape(str(v)).strip() if v is not None else ""


def parse(section):
    fac = [f for f in (section.get("faculty") or []) if f]
    primary = next((f for f in fac if f.get("primaryIndicator")), fac[0] if fac else None)
    inst = clean((primary or {}).get("displayName")) or "Staff"
    meets = []
    for m in section.get("meetingsFaculty") or []:
        t = m.get("meetingTime") or {}
        days = [idx for key, idx in DAY_KEYS if t.get(key)]
        b, e = hhmm(t.get("beginTime")), hhmm(t.get("endTime"))
        if not days or b is None or e is None:
            continue
        meets.append({
            "d": days, "b": b, "e": e,
            "room": clean(t.get("room")),
            "bldg": clean(t.get("building")) or clean(t.get("buildingDescription")),
            "bldgLong": clean(t.get("buildingDescription")),
            "type": clean(t.get("meetingTypeDescription") or "Class"),
        })
    return {
        "crn": section.get("courseReferenceNumber"),
        "s": section.get("subject"),
        "n": section.get("courseNumber"),
        "t": clean(section.get("courseTitle")),
        "seq": section.get("sequenceNumber"),
        "cr": section.get("creditHourLow") or section.get("creditHours"),
        "inst": inst,
        "open": bool(section.get("openSection")),
        "enr": section.get("enrollment"),
        "cap": section.get("maximumEnrollment"),
        "campus": clean(section.get("campusDescription")),
        "method": clean(section.get("instructionalMethodDescription")),
        "meet": meets,
    }


def fetch_term(term, label):
    total, session = 0, None
    for attempt, wait in enumerate([0, 2, 4, 7, 10], start=1):
        if wait:
            time.sleep(wait)
        session = open_session(term)
        try:
            total = search_page(session, term, 0).get("totalCount") or 0
        except Exception:
            total = 0
        if total:
            break
        log(f"  empty response (attempt {attempt}) — retrying with a new session")
        session.close()
        session = None
    if not total:
        raise SystemExit("Banner kept returning 0 sections — try again in a minute")

    log(f"{label} ({term}): {total} sections")
    out, offset = [], 0
    while offset < total:
        batch = search_page(session, term, offset)
        data = batch.get("data") or []
        if not data:
            break
        out.extend(parse(x) for x in data)
        offset += len(data)
        log(f"  {offset}/{total}")
        if offset < total:
            time.sleep(PAUSE)
    session.close()
    return out


def main():
    term_arg = sys.argv[1] if len(sys.argv) > 1 else None
    if term_arg:
        term, label = term_arg, {"202720": "Spring 2027"}.get(term_arg, term_arg)
    else:
        term, label = current_term()

    log(f"term {term} — {label}")
    out = fetch_term(term, label)

    subs = sorted({s["s"] for s in out if s.get("s")})
    courses = len({(s["s"], s["n"]) for s in out})
    payload = {
        "term": term,
        "termLabel": label,
        "fetchedAt": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "count": len(out),
        "subjects": len(subs),
        "courses": courses,
        "sections": out,
    }
    with open(OUT_TERM(term), "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    log(f"wrote sections_{term}.json — {len(out)} sections, {courses} courses, {len(subs)} subjects")
    # keep sections.json pointing at the open registration term for the week planner
    try:
        open_term = current_term()[0]
    except Exception:
        open_term = None
    if term == open_term:
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        log(f"also wrote sections.json — {os.path.getsize(OUT)//1024} KB")


if __name__ == "__main__":
    main()
