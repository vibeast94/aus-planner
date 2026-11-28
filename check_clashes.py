"""Check a degree plan for timetable clashes using real Banner sections.

Each plan term is matched to the sampled Banner terms of the same season
(Fall -> Fall 2025 + Fall 2026, Spring -> Spring 2026 + Spring 2027,
Summer -> both summer sessions of both years). Every distinct meeting pattern
a course ran in counts as one option, so the question answered is:

    "is there a choice of sections, one per course, with no overlap?"

If yes, the plan is schedulable and one working timetable is printed.
If no, the script prints the courses that cannot coexist, with the conflicting
times, so the plan can be changed deliberately.
"""

import json
import os
import sys
from itertools import combinations

HERE = os.path.dirname(os.path.abspath(__file__))

SEASON_TERMS = {
    "f": ["202610", "202710"],                    # Fall 2025, Fall 2026
    "s": ["202620", "202720"],                    # Spring 2026, Spring 2027
    "u": ["202530", "202540", "202630", "202640"],  # Summer I/II 2025 and 2026
}
TERM_LABEL = {"202610": "Fall 25", "202710": "Fall 26", "202620": "Spr 26",
              "202720": "Spr 27", "202530": "Su I 25", "202540": "Su II 25",
              "202630": "Su I 26", "202640": "Su II 26"}
DAY = {1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun"}

PLAN_TERMS = {  # plan term id -> (label, season)
    "y1f": ("Year 1 Fall", "f"), "y1s": ("Year 1 Spring", "s"), "sum1": ("Summer after Y1", "u"),
    "y2f": ("Year 2 Fall", "f"), "y2s": ("Year 2 Spring", "s"), "sum2": ("Summer after Y2", "u"),
    "y3f": ("Year 3 Fall", "f"), "y3s": ("Year 3 Spring", "s"), "sum": ("Summer after Y3", "u"),
    "y4f": ("Year 4 Fall", "f"), "y4s": ("Year 4 Spring", "s"),
    "y5f": ("Year 5 Fall", "f"), "y5s": ("Year 5 Spring", "s"),
}


def load_sections():
    out = {}
    for season, terms in SEASON_TERMS.items():
        for term in terms:
            path = os.path.join(HERE, f"sections_{term}.json")
            if not os.path.exists(path):
                continue
            data = json.load(open(path, encoding="utf-8"))
            for sec in data["sections"]:
                code = ((sec.get("s") or "").strip() + " " + (sec.get("n") or "").strip()).strip()
                blocks = []
                for m in sec.get("meet") or []:
                    for d in m.get("d") or []:
                        blocks.append((d, m["b"], m["e"]))
                pattern = tuple(sorted(blocks))
                out.setdefault(season, {}).setdefault(code, [])
                out[season][code].append({
                    "term": term,
                    "crn": sec.get("crn"),
                    "seq": sec.get("seq"),
                    "ins": sec.get("inst"),
                    "pattern": pattern,
                })
    return out


def fmt(block):
    d, b, e = block
    return f"{DAY.get(d, d)} {b//60:02d}:{b%60:02d}-{e//60:02d}:{e%60:02d}"


def pattern_text(pattern):
    if not pattern:
        return "no fixed meeting time"
    return ", ".join(fmt(x) for x in pattern)


def clash(a, b):
    """True when two meeting patterns overlap."""
    for (d1, b1, e1) in a:
        for (d2, b2, e2) in b:
            if d1 == d2 and b1 < e2 and b2 < e1:
                return True
    return False


# newest terms first, so the example timetable uses current data where possible
RECENCY = {"202720": 0, "202710": 1, "202640": 2, "202630": 3,
           "202620": 4, "202610": 5, "202540": 6, "202530": 7}


def dedupe(options):
    """One entry per distinct meeting pattern, keeping the most recent section."""
    seen = {}
    for o in sorted(options, key=lambda x: (RECENCY.get(x["term"], 9), str(x["seq"]))):
        if o["pattern"] not in seen:
            seen[o["pattern"]] = o
    return list(seen.values())


def solve(courses, options_by_course, limit=200000):
    """Backtracking search for one clash-free section per course."""
    order = sorted(courses, key=lambda c: (0 if not options_by_course[c] else 1,
                                           len(options_by_course[c])))
    choice = {}
    nodes = [0]

    def compatible(c, opt):
        for other, picked in choice.items():
            if clash(opt["pattern"], picked["pattern"]):
                return False
        return True

    def rec(i):
        nodes[0] += 1
        if nodes[0] > limit:
            raise TimeoutError
        if i == len(order):
            return True
        c = order[i]
        for opt in options_by_course[c]:
            if compatible(c, opt):
                choice[c] = opt
                if rec(i + 1):
                    return True
                del choice[c]
        return False

    ok = rec(0)
    return ok, choice


def main():
    plan_file = os.path.join(HERE, "plan_current.json")
    plan = json.load(open(plan_file, encoding="utf-8"))["plan"]
    secs = load_sections()
    report = []
    problems = 0

    for tid, codes in plan.items():
        if not codes or tid not in PLAN_TERMS:
            continue
        label, season = PLAN_TERMS[tid]
        pool = secs.get(season, {})
        options = {}
        missing = []
        for c in codes:
            opts = pool.get(c, [])
            if opts:
                options[c] = dedupe(opts)
            else:
                missing.append(c)
                options[c] = []          # no data - cannot clash, cannot prove free

        checkable = [c for c in codes if c not in missing]
        try:
            ok, choice = solve(checkable, options)
            timed_out = False
        except TimeoutError:
            ok, choice = False, {}
            timed_out = True

        report.append({"term": label, "tid": tid, "season": season, "codes": codes,
                       "missing": missing, "ok": ok, "choice": choice,
                       "timed_out": timed_out, "options": options})

    # ---- print ----------------------------------------------------------
    for r in report:
        print("=" * 78)
        print(f"{r['term']}  ({len(r['codes'])} courses)")
        if r["missing"]:
            print(f"  no section data: {', '.join(r['missing'])}")
        if not r["codes"]:
            continue
        if r["timed_out"]:
            print("  search too large — skipped")
            continue
        if r["ok"]:
            print("  OK - a clash-free timetable exists")
            for c in r["codes"]:
                if c in r["missing"]:
                    continue
                o = r["choice"].get(c)
                if not o:
                    continue
                print(f"    {c:9s} {TERM_LABEL.get(o['term'], o['term'])} §{o['seq']:<3s} "
                      f"{pattern_text(o['pattern'])}")
            continue

        # no assignment: find the pair(s) that cannot coexist
        problems += 1
        print("  CLASH - no combination of sections avoids overlap")
        hard = []
        for a, b in combinations([c for c in r["codes"] if c not in r["missing"]], 2):
            oa, ob = r["options"][a], r["options"][b]
            if oa and ob and all(clash(x["pattern"], y["pattern"]) for x in oa for y in ob):
                hard.append((a, b, oa, ob))
        if hard:
            for a, b, oa, ob in hard:
                print(f"    unavoidable: {a} vs {b}")
                print(f"      {a}: " + " | ".join(pattern_text(o["pattern"]) for o in oa[:3]))
                print(f"      {b}: " + " | ".join(pattern_text(o["pattern"]) for o in ob[:3]))
        else:
            tight = ", ".join(f"{c}({len(r['options'][c])})" for c in r["codes"]
                              if c not in r["missing"])
            print(f"    conflicts are only jointly unavoidable. options: {tight}")

    print("=" * 78)
    print(f"{len(report)} semesters checked, {problems} with unavoidable clashes")


if __name__ == "__main__":
    main()
