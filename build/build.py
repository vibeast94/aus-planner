import json, os, re, datetime

BASE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.dirname(BASE)
OUT = os.path.join(OUT_DIR, "Degree Planner.html")

tpl = open(os.path.join(BASE, "template.html"), encoding="utf-8").read()
reg = open(os.path.join(BASE, "reg.js"), encoding="utf-8").read()
week = open(os.path.join(BASE, "week.js"), encoding="utf-8").read()
plan = open(os.path.join(BASE, "plan.js"), encoding="utf-8").read()

d = json.load(open(os.path.join(BASE, "plan_data.json"), encoding="utf-8"))
off_path = os.path.join(OUT_DIR, "offerings.json")
if os.path.exists(off_path):
    o = json.load(open(off_path, encoding="utf-8"))
    d["offer"] = o["courses"]; d["offerTerms"] = o["terms"]; d["offerSampled"] = o.get("sampledList") or []
rec_path = os.path.join(OUT_DIR, "recent_sections.json")
if os.path.exists(rec_path):
    r = json.load(open(rec_path, encoding="utf-8"))
    d["recent"] = r["courses"]; d["recentTerms"] = r["terms"]

data = json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
html = (tpl.replace("__BUILD__", stamp).replace("__DATA__", data)
           .replace("__REGJS__", reg).replace("__WEEKJS__", week).replace("__PLANJS__", plan))
open(OUT, "w", encoding="utf-8").write(html)
print("build", stamp, "->", round(len(html.encode("utf-8"))/1024, 1), "KB")
