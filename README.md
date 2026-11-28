# AUS Degree Planner

A single-file planner for AUS engineering degrees: drag courses between semesters,
check prerequisites, plan minors and concentrations, build a weekly timetable,
and — when run locally — pull live sections and get seat alerts.

## Using it

**Online (static):** open the GitHub Pages link. Everything works except features
that need the local server: live seat checks, the professor search and seat alerts.
Those fall back to the saved class list.

**Locally (full):** install Python, then double-click `start-planner.vbs`.
It serves <http://127.0.0.1:8765/> and unlocks live sections.

## Rebuilding

    python build/build.py

Sources live in `build/` (`template.html`, `plan.js`, `week.js`, `reg.js`,
`plan_data.json`). The output is `Degree Planner.html`.

## Secrets

`alerts_config.json` (SMTP password) is git-ignored and must never be committed.
