"""Remove placement artefacts from catalog[*].r.

The 2026-27 catalogue writes entry-level requirements as
  "Prerequisite: MTH 001 or Engineering Math Placement Test"
  "Prerequisite: EPT score of 4 ... or WRI 001, or placement into WRI 101"
MTH 001/002/003, PHY 001 and WRI 001 are non-credit preparatory courses that
stand in for a placement test, and a course can never require itself.
Neither is a real prerequisite, so both are stripped. Idempotent.
"""
import json, re, pathlib

HERE = pathlib.Path(__file__).resolve().parent
DATA = HERE.parent / "plan_data.json"
PREP = re.compile(r"^[A-Z]{2,4} 00\d$")

d = json.loads(DATA.read_text(encoding="utf-8"))
c = d["catalog"]
touched = 0
for code, v in c.items():
    r = v.get("r") or []
    new = []
    for kind, codes in r:
        keep = [x for x in codes if x != code and not PREP.match(x)]
        if keep:
            new.append([kind, keep])
    if new != r:
        v["r"] = new
        touched += 1
        print(f"{code}: {r} -> {new}")
DATA.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
print("sanitized", touched, "records")
