"""Rebuild prerequisite clauses in build/plan_data.json from the catalogue's
raw prerequisite sentences.

Why: plan.js clauseStatus() treats each [kind, [codes]] group as OR-over-codes
and AND across groups.  The old data often stored several AND-ed prerequisites
inside one group, so the checker accepted any one of them.  This script parses
every raw "Prerequisite: ..." sentence into a boolean expression, converts it
to CNF (AND of OR groups) and writes the groups back.

It also:
  * refreshes the raw `pr` text from build/scripts/catalog_pr.json (produced by
    extract_catalog_pr.py from the 2026-27 catalogue PDF);
  * applies the verified catalogue corrections (MCE 487/488, COE 457, etc.);
  * restores the minor / major-elective options omitted from the data;
  * adds degrees.dsc.mje.dscMin = 9 (catalogue p.95 rule, not yet enforced in
    plan.js - follow-up).

Every change is appended to build/scripts/fix_prereqs.log.

Run:  python build/scripts/fix_prereqs.py [--dry-run]
"""
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.dirname(BASE)
DATA_PATH = os.path.join(BUILD, "plan_data.json")
PR_PATH = os.path.join(BASE, "catalog_pr.json")
LOG_PATH = os.path.join(BASE, "fix_prereqs.log")

CODE_RE = re.compile(r"\b([A-Z]{2,4})\s*(\d{3}[A-Z]?)\b")
PR_LABEL = re.compile(r"Prerequisites?\s*(?:/\s*concurrents?)?\s*:?\s*", re.I)
PR_CO_LABEL = re.compile(r"Prerequisites?\s*/\s*concurrents?\s*:?\s*", re.I)


def norm_codes(s):
    return CODE_RE.sub(lambda m: m.group(1) + " " + m.group(2), s)


# --------------------------------------------------------------------------
# Boolean parser: raw prerequisite sentence -> AST -> CNF
# --------------------------------------------------------------------------
class Node:
    __slots__ = ("op", "children", "opts", "kind")

    def __init__(self, op, children=None, opts=None, kind=None):
        self.op = op
        self.children = children or []
        self.opts = opts
        self.kind = kind


def preprocess(sentence):
    s = norm_codes(sentence).strip()
    kind = "pre"
    if PR_CO_LABEL.match(s):
        kind = "co"
        s = PR_CO_LABEL.sub("", s, count=1)
    else:
        s = PR_LABEL.sub("", s, count=1)
    s = s.rstrip(". ").strip()

    # "any one of A, B, C or D" is a bracketed OR list; wrap it as one term so
    # a preceding "and X" does not get pulled into the list.
    def _anyof(m):
        codes = re.findall(r"[A-Z]{2,4} \d{3}[A-Z]?", m.group(1))
        return " \u00a7[" + " or ".join(codes) + "\u00a7]"

    s = re.sub(
        r"\bany one of\s+((?:[A-Z]{2,4} \d{3}[A-Z]?)"
        r"(?:\s*(?:,|or)\s*[A-Z]{2,4} \d{3}[A-Z]?)+)",
        _anyof,
        s,
        flags=re.I,
    )
    s = re.sub(r"\b(?:both|all of|either)\s+", "", s, flags=re.I)
    s = re.sub(
        r"\bprerequisites?\s*/\s*concurrents?\s*:?", " \u00a7CO\u00a7 ", s, flags=re.I
    )
    return kind, s


def tokenize(s, init_kind):
    toks = []
    kind = init_kind
    pat = re.compile(
        r"\b([A-Z]{2,4}) (\d{3}[A-Z]?)\b|\b(and|or)\b|([,;])|(\u00a7\[[^\u00a7]*\u00a7\])|\u00a7CO\u00a7"
    )
    for m in pat.finditer(s):
        if m.group(1):
            toks.append(("atom", [m.group(1) + " " + m.group(2)], kind))
        elif m.group(3):
            toks.append(("op", m.group(3).lower()))
        elif m.group(4):
            toks.append(("op", m.group(4)))
        elif m.group(5):
            opts = re.findall(r"[A-Z]{2,4} \d{3}[A-Z]?", m.group(5))
            toks.append(("atom", opts, kind))
        else:
            kind = "co"
    return toks


def parse_sentence(sentence):
    init_kind, s = preprocess(sentence)
    toks = tokenize(s, init_kind)
    if not toks:
        return None
    # split on ';' (semicolon joins clauses with and/or per the following word)
    segs, cur = [], []
    for t in toks:
        if t == ("op", ";"):
            if cur:
                segs.append(cur)
                cur = []
        else:
            cur.append(t)
    if cur:
        segs.append(cur)

    def parse_chain(chunk):
        leading = None
        if chunk and chunk[0][0] == "op" and chunk[0][1] in ("and", "or"):
            leading = chunk[0][1]
            chunk = chunk[1:]
        if not chunk:
            return leading, None
        groups = [[]]
        for t in chunk:
            if t[0] == "op" and t[1] == "or":
                groups.append([])
            elif t[0] == "atom":
                groups[-1].append(t)
        terms = []
        for grp in groups:
            if not grp:
                continue
            node = None
            for a in grp:
                n = Node("atom", opts=a[1], kind=a[2])
                node = n if node is None else Node("and", [node, n])
            if node is not None:
                terms.append(node)
        if not terms:
            return leading, None
        node = terms[0]
        for t in terms[1:]:
            node = Node("or", [node, t])
        return leading, node

    result = None
    for seg in segs:
        chunks, cur = [], []
        for t in seg:
            if t == ("op", ","):
                if cur:
                    chunks.append(cur)
                    cur = []
            else:
                cur.append(t)
        if cur:
            chunks.append(cur)
        segres = None
        for ch in chunks:
            lead, node = parse_chain(ch)
            if node is None:
                continue
            if segres is None:
                segres = node
            else:
                segres = Node(lead if lead in ("and", "or") else "and", [segres, node])
        if segres is None:
            continue
        lead = None
        if seg and seg[0][0] == "op" and seg[0][1] in ("and", "or"):
            lead = seg[0][1]
        if result is None:
            result = segres
        else:
            result = Node(lead if lead in ("and", "or") else "and", [result, segres])
    return result


def simplify(clauses):
    uniq = []
    for c in clauses:
        seen = []
        for a in c:
            if a not in seen:
                seen.append(a)
        uniq.append(seen)
    # absorption: drop any clause that is a superset of another clause
    keep = []
    for i, c in enumerate(uniq):
        s = set(c)
        if any(
            i != j and set(d) <= s and (len(set(d)) < len(s) or j < i)
            for j, d in enumerate(uniq)
        ):
            continue
        keep.append(c)
    out, seen = [], set()
    for c in keep:
        k = frozenset(c)
        if k in seen:
            continue
        seen.add(k)
        out.append(c)
    return out


def to_cnf(node):
    if node.op == "atom":
        return [[(o, node.kind) for o in node.opts]]
    if node.op == "and":
        out = []
        for ch in node.children:
            out += to_cnf(ch)
        return simplify(out)
    if node.op == "or":
        a = to_cnf(node.children[0])
        b = to_cnf(node.children[1])
        out = []
        for ca in a:
            for cb in b:
                out.append(ca + [x for x in cb if x not in ca])
        return simplify(out)
    raise ValueError(node.op)


def parse_to_r(sentence):
    """Return r = [[kind, [codes]], ...] or []."""
    node = parse_sentence(sentence)
    if node is None:
        return []
    clauses = to_cnf(node)
    out = []
    for cl in clauses:
        kinds = {k for _, k in cl}
        # A CNF clause is OR-over-atoms; its kind must be single.  Three
        # catalogue sentences mix pre and co atoms in one OR clause (ELE 360;
        # ELE 440; MCE 466).  Keep the weaker "co" timing rather than raise a
        # false error on a concurrently-taken alternative.
        kind = "co" if "co" in kinds else "pre"
        codes = []
        for code, _ in cl:
            if code not in codes:
                codes.append(code)
        out.append([kind, codes])
    return out


# --------------------------------------------------------------------------
# Verified catalogue corrections (2016-27 catalogue page refs in comments)
# --------------------------------------------------------------------------
RECORD_OVERRIDES = {
    # p.220 (printed), MCE 487 Turbomachines; MCE 488 was holding its data
    "MCE 487": {
        "t": "Turbomachines",
    },
    "MCE 488": {
        "t": "Introduction to Computational Fluid Dynamics (CFD)",
        "cr": 3,
        "d": (
            "Explores discretization techniques and solution algorithms; finite "
            "difference solutions to classical model equations pertinent to wave "
            "phenomena, diffusion phenomena, or equilibrium, boundary and initial "
            "conditions and stability considerations, application into equations "
            "of fluid mechanics and heat transfer, using software packages in "
            "solving CFD problems"
        ),
        "pr": "Prerequisite: MCE 325; prerequisite/concurrent: MCE 344.",
        "hrs": ["2", "3", "3"],
    },
    # p.209 COE 457 had an empty description and a placeholder prerequisite
    "COE 457": {
        "t": "Internet and Internet of Things (IoT) Programming",
        "cr": 3,
        "d": (
            "Focuses on Internet and Internet of Things (IoT) programming. Topics "
            "include programming using Internet and IoT protocols, advanced "
            "JavaScript programming, NSQL databases, cross-platform web-application "
            "development, and architectures for Internet of Things"
        ),
        "pr": "Prerequisites: COE 371 and CMP 310.",
        "hrs": ["3", "1", "3"],
    },
}


def update_minors(data, log):
    minors = data["minors"]

    # --- Data Science minor electives (catalogue p.100) -------------------
    dsc_add = ["CHE 443", "ECO 451", "ECO 452", "MDC 311"]
    elec = minors["dsc"]["elec"]
    for c in dsc_add:
        if c not in elec:
            elec.append(c)
            log.append(f"MINOR dsc.elec: added {c}")
    # keep a readable order: CHE 443 after ACC 380; ECO 451/452 after ECO 351;
    # MDC 311 after ISA 377
    order_hint = [
        "ACC 380", "CHE 443", "CMP 305", "CMP 320", "CMP 333", "COE 375",
        "ELE 360", "ECO 350", "ECO 351", "ECO 451", "ECO 452", "ELE 456",
        "ELE 460", "FIN 430", "INE 323", "INE 415", "ISA 301", "ISA 377",
        "MDC 311", "MTH 221", "MTH 350", "MTH 382", "STA 233", "UPL 302",
    ]
    if set(elec) <= set(order_hint):
        minors["dsc"]["elec"] = [c for c in order_hint if c in elec]

    # --- Applied and Computational Mathematics minor (pp.99-100) ----------
    acm = minors["acm"]
    # Requirement is "MTH 343 or CVE 325 or MCE 325" (p.99) - restore the
    # catalogue alternatives that were previously narrowed to MTH 343 only.
    new_req = ["MTH 343", "CVE 325", "MCE 325"]
    if acm.get("req") != new_req:
        log.append(f"MINOR acm.req: {acm.get('req')} -> {new_req}")
        acm["req"] = new_req
    new_label = "MTH 343 or CVE 325 or MCE 325 \u2014 required"
    if acm.get("reqLabel") != new_label:
        log.append(f"MINOR acm.reqLabel: {acm.get('reqLabel')!r} -> {new_label!r}")
        acm["reqLabel"] = new_label

    acm_add = ["CMP 305", "CMP 333", "CMP 466", "MTH 205", "MTH 221", "ELE 311", "COE 375"]
    for c in acm_add:
        if c not in acm["elec"]:
            acm["elec"].append(c)
            log.append(f"MINOR acm.elec: added {c}")
    # elecAll is the union used for overlap checks; keep it in step
    old_all = list(acm.get("elecAll", []))
    if acm.get("elecAll") != acm["elec"]:
        acm["elecAll"] = list(acm["elec"])
        log.append(
            "MINOR acm.elecAll: synced with acm.elec "
            f"({sorted(set(acm['elec']) - set(old_all))} added)"
        )


def update_degrees(data, log):
    degs = data["degrees"]

    # --- BSME major electives: add MCE 494 special-topics placeholder ------
    me = degs["me"]["mje"]
    if "MCE 494" not in me["core"]:
        # catalogue p.141 lists it just before SFE 410
        try:
            at = me["core"].index("SFE 410")
        except ValueError:
            at = len(me["core"])
        me["core"].insert(at, "MCE 494")
        log.append("DEGREE me.mje.core: added MCE 494 (approved special topics)")

    # --- BSDSC major electives: add DSC 394/494 special-topics placeholders -
    dsc = degs["dsc"]["mje"]
    for c in ("DSC 394", "DSC 494"):
        if c not in dsc["core"]:
            try:
                at = dsc["core"].index("DSC 410")
            except ValueError:
                at = len(dsc["core"])
            dsc["core"].insert(at, c)
            log.append(f"DEGREE dsc.mje.core: added {c} (special topic courses)")

    # --- p.95: min 9 ch of the 15-ch BSDSC major electives must be DSC ----
    if dsc.get("dscMin") != 9:
        dsc["dscMin"] = 9
        log.append("DEGREE dsc.mje.dscMin: set to 9 (p.95 rule; plan.js enforcement TBD)")

    # keep the human-readable notes in step with the new data
    notes = degs["dsc"].setdefault("notes", [])
    rule_note = ("Major electives: minimum 15 ch from the list, with at least "
                 "9 ch in DSC courses (p.95); DSC 394/494 are the approved "
                 "special-topic options.")
    if rule_note not in notes:
        notes.append(rule_note)
        log.append("DEGREE dsc.notes: documented 9-ch DSC minimum")
    notes_me = degs["me"].setdefault("notes", [])
    me_note = "MCE 494 = approved special topic courses in mechanical engineering (p.141)."
    if me_note not in notes_me:
        notes_me.append(me_note)
        log.append("DEGREE me.notes: documented MCE 494 special topics")


def norm_r(r):
    return [[k, list(g)] for k, g in (r or [])]


def main():
    dry = "--dry-run" in sys.argv
    data = json.load(open(DATA_PATH, encoding="utf-8"))
    cat = data["catalog"]
    catalog_pr = json.load(open(PR_PATH, encoding="utf-8")) if os.path.exists(PR_PATH) else {}
    log = []

    # 1. record-level corrections -------------------------------------------
    for code, fields in RECORD_OVERRIDES.items():
        rec = cat.setdefault(code, {})
        for k, v in fields.items():
            if rec.get(k) != v:
                old = rec.get(k)
                log.append(f"RECORD {code}.{k}: {json.dumps(old, ensure_ascii=False)} -> {json.dumps(v, ensure_ascii=False)}")
                rec[k] = v

    # 2. refresh raw pr text from PDF extraction ----------------------------
    for code, pr in catalog_pr.items():
        if code not in cat:
            continue
        rec = cat[code]
        old = rec.get("pr", "")
        if old != pr:
            log.append(f"PR {code}: {json.dumps(old, ensure_ascii=False)} -> {json.dumps(pr, ensure_ascii=False)}")
            rec["pr"] = pr

    # 3. parse every raw pr sentence into CNF groups ------------------------
    stats = {"changed": 0, "groups_before": 0, "groups_after": 0,
             "merged_before": 0, "cleared": 0, "unchanged": 0}
    for code, rec in sorted(cat.items()):
        old_r = norm_r(rec.get("r"))
        pr = rec.get("pr", "")
        new_r = parse_to_r(pr) if pr else []
        if not pr and not old_r:
            continue
        if pr and not new_r and old_r:
            # No course code in the prerequisite text but old data had an
            # index-derived list: the catalogue sentence is the authority.
            pass
        stats["groups_before"] += len(old_r)
        stats["groups_after"] += len(new_r)
        if any(len(g) > 1 for _, g in old_r):
            stats["merged_before"] += 1
        if new_r != old_r:
            stats["changed"] += 1
            if old_r and not new_r:
                stats["cleared"] += 1
            log.append(
                "R {}: {} -> {}".format(
                    code,
                    json.dumps(old_r, ensure_ascii=False),
                    json.dumps(new_r, ensure_ascii=False),
                )
            )
            rec["r"] = new_r
        else:
            stats["unchanged"] += 1

    # 4. minor / degree list restorations -----------------------------------
    update_minors(data, log)
    update_degrees(data, log)

    print("changes:", len(log))
    print("prereq records changed:", stats["changed"],
          "(groups", stats["groups_before"], "->", stats["groups_after"],
          ", records with merged group before:", stats["merged_before"], ")")
    for line in log[:25]:
        print(" ", line[:180])
    if len(log) > 25:
        print(f"  ... {len(log) - 25} more (see log)")

    if dry:
        print("dry run: no files written")
        return
    json.dump(data, open(DATA_PATH, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    with open(LOG_PATH, "a", encoding="utf-8") as f:
        f.write("\n=== fix_prereqs run ===\n")
        for line in log:
            f.write(line + "\n")
    print("wrote", DATA_PATH, "and", LOG_PATH)


if __name__ == "__main__":
    main()
