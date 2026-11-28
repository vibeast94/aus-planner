"""Build offerings.json — which term each AUS course was actually scheduled in.

Sources (AUS Banner public class search, harvested snapshots):
    202710  Fall 2026      (this fall)
    202720  Spring 2027    (next spring, registration open)
    202630  Summer I 2026  (past summer)
    202640  Summer II 2026

A course is marked available in a season if at least one section of it was
published for ANY term sampled in that season (two years, so Fall means
Fall 2025 or Fall 2026). This is evidence, not a promise: a course
that only appears in one snapshot may still run in another term, and a course
missing from all three may simply not have been scheduled yet.

Output: {code: {"f":1,"s":1,"u":0,"n":[fall,spring,summer section counts]}}
"""

import json
import os
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
# two academic years: 2025-26 (past) and 2026-27 (current)
TERMS = {
    "202610": "f", "202710": "f",          # Fall 2025, Fall 2026
    "202620": "s", "202720": "s",          # Spring 2026, Spring 2027
    "202530": "u", "202540": "u",          # Summer 2025, Summer II 2025
    "202630": "u", "202640": "u",          # Summer 2026, Summer II 2026
}
LABELS = {"202610": "Fall 2025", "202620": "Spring 2026",
          "202530": "Summer I 2025", "202540": "Summer II 2025",
          "202710": "Fall 2026", "202720": "Spring 2027",
          "202630": "Summer I 2026", "202640": "Summer II 2026"}
ORDER = ["202530", "202540", "202610", "202620", "202630", "202640", "202710", "202720"]


def main():
    seen = defaultdict(lambda: {"f": 0, "s": 0, "u": 0})
    names = {}
    term_meta = {}
    for term, season in TERMS.items():
        path = os.path.join(HERE, f"sections_{term}.json")
        if not os.path.exists(path):
            print(f"  missing {path}")
            continue
        data = json.load(open(path, encoding="utf-8"))
        term_meta[term] = {
            "label": LABELS.get(term, term),
            "sections": data.get("count", len(data.get("sections", []))),
            "fetchedAt": data.get("fetchedAt"),
        }
        for sec in data["sections"]:
            code = ((sec.get("s") or "").strip() + " " + (sec.get("n") or "").strip()).strip()
            if not code:
                continue
            seen[code][season] += 1
            if code not in names and sec.get("title"):
                names[code] = sec["title"]

    out = {}
    for code, c in sorted(seen.items()):
        out[code] = {
            "f": 1 if c["f"] else 0,
            "s": 1 if c["s"] else 0,
            "u": 1 if c["u"] else 0,
            "n": [c["f"], c["s"], c["u"]],
            "t": names.get(code, ""),
        }

    sampled = {"f": [], "s": [], "u": []}
    for term in ORDER:
        if term in term_meta:
            sampled[TERMS[term]].append(LABELS[term])
    payload = {
        "terms": term_meta,
        "seasons": {"f": "Fall", "s": "Spring", "u": "Summer"},
        "sampled": sampled,
        "sampledList": [LABELS[t] for t in ORDER if t in term_meta],
        "count": len(out),
        "courses": out,
    }
    path = os.path.join(HERE, "offerings.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote offerings.json — {len(out)} courses, {os.path.getsize(path)//1024} KB")

    print("  sampled:", ", ".join(payload["sampledList"]))
    f_only = [c for c, v in out.items() if v["f"] and not v["s"] and not v["u"]]
    s_only = [c for c, v in out.items() if v["s"] and not v["f"] and not v["u"]]
    both = [c for c, v in out.items() if v["f"] and v["s"]]
    print(f"  fall only: {len(f_only)}   spring only: {len(s_only)}   both: {len(both)}")
    print("  fall-only sample:", ", ".join(sorted(f_only)[:8]))
    print("  spring-only sample:", ", ".join(sorted(s_only)[:8]))
    for code in ("ARA 105", "MTH 205", "CMP 120", "PHY 102", "NGN 397"):
        v = out.get(code)
        print(f"  {code}: " + (f"f={v['f']} s={v['s']} u={v['u']} n={v['n']}" if v else "NOT FOUND"))


if __name__ == "__main__":
    main()
