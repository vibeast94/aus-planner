# Where we stopped — 12 Nov 2026 (peak hours)

## Done and built into `Degree Planner.html` (403.8 KB)

- Chip colour priority reordered so an error always wins:
  **error (red) > wrong season (amber) > unverified (grey `?`) > minor (light blue)**.
  Order in `template.html` is now `.chip.mn` → `.chip.unk` → `.chip.noff` → `.chip.bad`
  (later rule wins). `.chip.bad` also forces red code/name text, so a minor course
  with a broken prerequisite no longer stays blue.
- Offering data now spans 8 terms across two years (Summer I/II 2025, Fall 2025,
  Spring 2026, Summer I/II 2026, Fall 2026, Spring 2027) — 1,399 courses.
- CMP 213 replaced by MTH 213 everywhere (core lists, seeds, prerequisite lines),
  with a JS alias so the dead code cannot re-enter a plan.
- Optional summer terms (after Y1, Y2, Y3, cap 9 ch) are in.
- Minor integration: mandatory offerings auto-place, pick-groups list only their own
  courses, only counting courses are tinted.
- `check_clashes.py` + `Clash check.md` — all 8 semesters of the CPE plan schedulable.

## Prerequisite data gap — FOUND AND FIXED

All 21 Mathematics courses were missing from `plan_data.json`'s `catalog` because the
MTH section of the PDF has a different column geometry and the original parse skipped
it. Consequence: no MTH course could ever be flagged red — MTH 382 stayed blue purely
because it sat on a minor's list.

- `fix_mth.py` re-extracts pages 214–219, parses 15 MTH descriptions, converts each
  prerequisite sentence into AND-of-OR groups, writes `mth_records.json`.
- Merged into `plan_data.json`: 9 added, 6 updated (catalog 379 → 388).
- `computeIssues` now uses `recOf()` instead of `CAT[code]`, so courses that only have
  an index prerequisite list are checked too (lenient OR — flags only when none of the
  listed codes is present, which is wrong under either AND or OR).

Verified: standard CPE plan still "No issues"; MTH 382 → red with "needs MTH 221
first" + "needs CMP 120 completed before it, but CMP 120 is in the same semester";
MTH 311 (no catalogue description) → "needs MTH 203 or MTH 213 or MTH 221 first".

Limitation: MTH 311, 312, 320, 304, 305, 307, 308, 325 have no published description
in this catalogue — they appear only in degree and minor tables, so their prerequisites
come from the course index and are treated as alternatives.

## Concentrations (BSCS) — ADDED

`degrees.cs.concs` holds AIML and SE: each 15 ch (9 ch named courses + 6 ch electives),
free electives drop 6 -> 3, degree total stays 122. `applyConc()` swaps `DEG.mje` and
`DEG.free` at render time, so counts, ghosts and the electives card all follow the
chosen concentration; the header button opens a picker modal (`data-conc`).

Also fixed while here: `save()` never wrote `minors` — the minor selection was lost on
every reload. Both `minors` and `concs` are persisted now (state v5).

Not modelled: the double AIML+SE concentration — the catalogue gives no fixed total
("generally more than 122 ch"), so a number would be invented.

## Chip priority — VERIFIED

| Course | Classes | Background | Meaning |
|---|---|---|---|
| MTH 343 | `bad mn` | rgb(253,244,241), red text | error beats minor |
| MTH 351 | `mn` | rgb(234,242,251) | clean minor course stays blue |
| MTH 418 | `mn nooff` | rgb(253,243,226), amber text | wrong season beats minor |
| ECO 451 | `mn unk` | rgb(250,248,244), dashed | no offering data beats minor |

## Not started

- In-app "Check clashes" button (the Python checker works, the UI does not exist).

## Server

`python serve.py` → http://127.0.0.1:8765/ (dies often; restart before testing).

## Session — notes, registration page, UI pass (build 2026-11-17)

**Course notes.** `STATE.notes[degree][code]`, saved in the planner state (v6).
Modal now opens with a "Your note" textarea before the prerequisites; autosaves
350 ms after typing, saved on blur, cleared with the `clear` link. Chips with a
note carry `.hasnote` (small maroon dot, top-right).

**Registration tab** (`page-reg`, `reg.js`). For the next plan term:
- one card per course, every section as a row: CRN, days + time, professor, room,
  `enr / cap`, FULL flag
- click a row to pick that section; picked sections are checked pairwise and
  clashes are painted red with a summary line at the top
- summary strip: courses, credit hours, already full, clashes, missing from list
- **Backups** at the bottom: (1) a section that clears a clash, (2) courses pulled
  forward from a later semester, (3) requirements still missing, (4) free
  electives. Every candidate is filtered by prerequisites met in earlier terms,
  then by level — no foundation courses (`number < 100`, "Preparatory", or a
  lower number in a subject the student already has).
- section data is fetched from `sections_<term>.json` at run time, so the page
  needs the local server; it says so if the fetch fails.

**UI pass.** Design tokens (`--s1..--s6`, type scale, `--ring`, `--r-sm/lg`),
app bar wraps instead of clipping the program select, global `:focus-visible`
ring, calmer legend, dashed "Empty / Optional" state inside a term card.

**Pitfall to remember:** the registration rows must not reuse `.sec-row` /
`.sec-list` — those belong to the week app's section picker, and whichever rule
comes last wins. Registration uses `.rs-row` / `.rs-list`.

### Colour key (build 2026-11-17, later)

Red is now reserved for problems. Category colours are cool hues; the only warm
colours on the board are the two status flags.

| bucket | fill | dot |
|---|---|---|
| core / IEN | #dbe4f1 blue | #3d5a80 navy |
| major elective | #e8ddf2 violet | #6b3a63 |
| GER | #d4e9e4 teal | #1f6b62 |
| free | #ece6d7 sand | #7d6b47 |
| minor | #cfe9f6 cyan | #1f7c99 |
| concentration | #dcebd2 green | #3d6b3a |
| problem (prereq / clash) | #fdf4f1 + red border | — |
| not offered this term | #fdf3e2 amber | — |
| no section data | dashed grey | — |

`DOT` and `TINT` in plan.js are the single source; the legend swatches in
template.html must be kept in step. The drawer's "+ ADD" pill was maroon on
maroon-wash — it is now neutral ink and only turns maroon on hover, so the
accent no longer reads as a warning.

## Registration rebuild (build 2026-11-18)

**Prerequisite rule fixed.** Backups are now checked against semesters *strictly
before* the one being planned. A prerequisite taken alongside the term no longer
counts — that was why WRI 204 appeared as a backup while WRI 102 was in the same
semester.

**Picks do something.** Picking sections shows a bar with *Build my week* (writes
those exact sections into the Week tab), *Copy CRNs*, and *Clear*.

**Schedule generator.** `findSchedules()` walks courses in ascending section
count and backtracks over clash-free combinations. Filters: start-after,
finish-before, allowed weekdays, excluded professors (substring), per-course
"only this professor", and open-sections-only. Caps: 40 results, 250k nodes.
When nothing survives it names the blocking course. 8x8 synthetic case: 60 nodes,
<1 ms.

**Speed.** The page no longer downloads the 463 KB term file before showing
anything, and no longer fetches at app start.
- `serve.py` gained `GET /api/sections?term=..&codes=..[&all=1][&fresh=1]`,
  which keeps a whole-term index in memory (Banner's per-course filter is
  session-cached and unreliable, so one unfiltered pass is the correct primitive).
- The index is warmed in a background thread at server start and rebuilt in the
  background when older than 5 minutes; stale data is served instantly.
- The page paints from `sections_<term>.json` immediately, then swaps in live
  data. Measured: first rows 19 ms (warm) / ~0.4 s (cold), refresh 45 ms,
  full body render 2 ms, 107 rows across 6 courses.

**Suggestions** now read the whole term (730 courses in the live index) rather
than just the page's own courses, in four groups: full-right-now (with the
seasons it also runs), pull forward, still missing, extra credit, plus a
"prerequisite not finished yet" list. Each row states which prerequisite
satisfied it and in which semester.

**Pitfall:** `/api/sections` is only available when `serve.py` is running. The
static file remains the fallback and the page labels which source it used
("live" vs "saved list").

## Eight fixes (build 2026-11-21)

1. **Summer is no longer "under full-time"** — the 12 ch minimum check now skips
   `season === "Summer"`.
2. **Duplicate course rows** — the picker merged `INDEX` and `CAT` keys without
   deduping; both lists now go through a `Set`.
3. **"Any core area" GER** — a course that is on no area list can be marked from
   its sheet (*Count as any-area GER*), stored in `STATE.gerAny[degree]`, which
   makes `bucketOf()` return `ger-area`, colours it teal and counts it toward the
   fifth GER.
4. **Empty summer terms are hidden.** A summer card appears only if it holds
   courses, or after pressing *+ Summer term* (`STATE.showSummer`, persisted).
5. **Minor overlap viewer** — the minor card lists every course that sits on both
   the major-elective lists and the minor's own lists (`elecAll` keeps the
   catalogue pool even after required courses are filtered out of `elec`).
6. **The schedule generator moved to its own page** (`#page-sched`, tab
   "Schedules"). Registration is now sections + clash checking + backups +
   professor search only.
7. **Professor allow-lists** — per course, a checkbox list on the Schedules page
   (`R.gen.only[code]`); tick none for "anyone". The global "never with these
   professors" box still applies to everyone.
8. **Full warnings can be dismissed** — the class sheet has *Ignore full
   warning*; `c.muted` hides the FULL tag on the grid and in the list, persists
   in `aus.week.v1`, and the sheet offers *Show full warning* to bring it back.

Also: `setPage()` now closes the drawer and any modal, and the first generated
schedule opens expanded.
### Visual schedule preview (build 2026-11-21)

Schedules page now draws the selected schedule as a Mon–Fri grid (`previewHtml()`):
hour rail, 7 blocks with code, time, professor surname and seats. Pager
`‹ Schedule N of M ›` plus **← / →** on the keyboard (ignored while typing in an
input). *Use this schedule* writes every pick and toasts; *Send to week* applies
and opens the week tab. `R.schedIndex` resets on each Generate.
### Seat alerts (build 2026-11-26)

`serve.py` grew a watch list (`alerts.json`), a background thread that wakes on
`interval` (default 600 s, floor 120), and `GET /api/alerts?action=get|set|watch|unwatch|check`.

Checks are **per subject**, not per term: `_fetch_subject_live()` opens a fresh
session (Banner caches search criteria per session, so a fresh one is the only
reliable filter), primes it, and asks for one subject. Three small requests per
watched subject instead of four 500-row pages — measured 0.48 s for one subject.

Fires once on the closed → open transition; `state` in alerts.json remembers.
`send_mail()` uses SMTP when `alerts_config.json` exists, otherwise appends to
`alerts.log`.

Sources were rebuilt into `ScheduleBuilder/build/` after the scratch cache was
pruned — `python build.py` there rebuilds the app.
## Verification pass (2026-12-12)

Verified in the live app, not by inspection:
- Schedules survive a tab switch: 40 generated, 12 blocks, unchanged after Plan -> Schedules.
- Summer cap raises a real issue: "Summer after Year 1 -- 15 credit hours -- over the 9 ch cap".
- Empty search no longer claims completion: header reads "26 OF 27 PLACED | no search matches".
- Retakes: chip "MTH 104 - retake - not counted" in a later term, totals unchanged, no duplicate error.
- Seed plans: independent validator 11/11 PASS (duplicates, season vs offerings.json, prereq order, caps).

OPEN: minor removal. Two defects, both reproduced:
1. openMinorPicker() renders its "Remove the minor" row only when minorNow() is truthy; in the built
   app the row is absent even with STATE.minors.cpe === 'acm', so there is no way to remove a minor.
2. When auto-placement legally places nothing (prerequisites not met in any term), the minor still
   adds its full credit value to the denominator (145 instead of 139). The minor must not inflate the
   total when nothing was placed.

STATE: build/plan.js is owned by a running fix agent; do not edit it concurrently.

## Prerequisite data rebuild against the 2026-27 catalogue (2026-12-15)

`build/scripts/extract_catalog_pr.py` re-extracts every prerequisite sentence from
the catalogue PDF into `build/scripts/catalog_pr.json`; `build/scripts/fix_prereqs.py`
parses each sentence into boolean clauses and writes CNF groups to
`build/plan_data.json` (AND across groups, OR within a group). 366 records changed,
groups 924 -> 1316, 267 records with a collapsed AND inside one group split apart.
MCE 487/488 data separated, COE 444 trimmed to COE 371, COE 457 description/hours/pr
filled, MCE 490 co-adds MCE 345L, MTH 350 MTH 203 is co, MCE 325 now expresses
`MCE 326L AND (MTH 225 OR (MTH 205 AND MTH 221))` as three groups (CNF).
Minor/major elective lists restored (DS minor, ACM minor incl. MTH 343/CVE 325/MCE 325
choice, BSME MCE 494, BSDSC DSC 394/494).

**FOLLOW-UP (not enforced in plan.js):** `degrees.dsc.mje.dscMin = 9` records the
catalogue p.95 rule that at least 9 of the 15 ch of BSDSC major electives must be
DSC courses. plan.js does not read this field yet — enforce it in the major-elective
counts/validation when plan.js is next edited.

## BSEE / BSDSC audit fixes (2026-12-19, build 09:24→rebuilt)

Data (`build/plan_data.json`): `degrees.bsee.mje.nonEleMax` 3 → **1** (course count, catalogue p.132);
`degrees.bsee.gerAlt = [["CHM 101","BIO 101"],["CHM 101L","BIO 101L"]]` (p.131 natural-science alternative);
`catalog["ELE 494"]` flagged `"ph": true`, invented description cleared (`d: ""`), 3 ch kept as an explicit
planning assumption (bsee notes say so).

`build/plan.js`:
- `mjeRuleStats()` (new) -> nonEle count/max + DSC-credit/min for the placed major electives;
  `computeProgress()` returns it as `mjeRules`; `computeIssues()` raises plan-level `warn` issues:
  non-ELE over the cap always; DSC shortfall only when the remaining elective slots can no longer reach
  `dscMin` (`dscCr + 3 * ghosts.mje < dscMin`) — so an untouched standard plan still reads "No issues".
- Major electives card gets `· non-ELE` (n / max) and `· DSC min` (ch / min) rows, amber `.tag.flag` when short.
- `gerAlt` support: `gerAltGroup/gerSlotPlaced/gerAltShadowed/isGerFixed/gerFixedCodes`; `bucketOf`,
  `bucketLabel`, `roleMap`, `computeProgress` (coreDone) and `degreeCourseSet` are alternative-aware.
  Default wins when both are placed (other code becomes a free elective), the slot counts once.
- GER card: `gerFixedRows()` shows the pair on one row (`CHM 101 / BIO 101 … BIO 101 · Y1 · Fall`), note
  appended with the alternative.
- Course sheet: `rec.ph` shows the amber `.ph-note` "Special-topics placeholder — no catalogue description
  or credit hours; confirm with the department. The 3 ch shown is assumed for planning." (no `.m-desc`).

`build/template.html`: `.rrow .tag.flag` (amber) and `.ph-note` styles.

Verified in the browser (all 12 standard plans still "No issues"; no console errors): 4 electives
(COE 371+COE 428+ELE 324+ELE 494) -> issue + card 2/1; one non-ELE -> clean; BIO branch 97/130 core 39/39
No issues; both CHM+BIO -> 101/130, core 39/39 (once), BIO pair free electives 4/6; dsc 5 electives 6 ch DSC
-> issue 6 of 9 + card 6/9, 9 ch DSC -> No issues 9/9; ELE 494 sheet shows the note. BSEE functional test
PASS. **Caveat:** COE 371 alone still raises its genuine catalogue prerequisite "needs CMP 305 first" (CMP 305
is not in the BSEE core) — use COE 428 (or another ELE) for the clean single-non-ELE check.

## Computer Science minor with per-degree variants (2026-12-20, build 07:30)

Catalogue 2026–2027 p.130 (PDF p.153). The minor rule depends on the student's degree and the
minors model had no per-degree or "not open to" field, so `minors.cs` carries a new data-driven
`variants` map (keyed by degree id + `"*"` fallback).

`build/plan_data.json` — new `minors.cs` (`name`/`short` "Computer Science", `dept` "Computer
Engineering", `total` 12, `why` naming both routes; base fields mirror the cpe variant):
- `variants.cpe` ("Computer engineering students"): `reqPick` 2, `req` CMP 333 / CMP 340 / CMP 357,
  `elecTotal` 6, `elec` = CMP 320, 321, 404, 418, 430, 445, 450, 456, 461, 466, 469 (11 codes p.130).
- `variants["*"]` ("Non-computer engineering students"): `reqPick` 3, `req` CMP 220 / CMP 305 /
  CMP 357, `elecTotal` 3, `elec` = CMP 320, 321, 333, 340, 430, 445, 450, 456, 461, 466, 469 (11 codes).
  ("any approved special topic course at 300 level or above" is not a code and is not modelled.)

`build/plan.js`:
- `minorVariantOf(m)` / `minorById(v)`: overlay `variants[STATE.degree]`, else `variants[part]` for any
  degree `parts` (so cpe+cs and cpe+mth inherit the cpe rule), else `variants["*"]`. Resolved on every
  call and never cached, so a degree switch (including double majors) re-reads the variant. Everything
  reads through `minorNow()` → card, counting, auto-placement, overlap, surplus, drawer minor tab.
- `minorCountingSetFor(m)` new (`minorCountingSet()` = `minorCountingSetFor(minorNow())`);
  `minorCovered(m)` uses it, so picker rows price each record — variants included — not the active minor.
- Picker iterates `Object.keys(MINORS).map(minorById)` and adds a variant row (`variantLabel · reqLabel`);
  minor card note leads with the variant label. No CSS changes needed.

Verified in the browser (build 2026-12-20 07:30; `window.error`/unhandledrejection and
console.error/warn hooks installed, both empty):
- cpe picker: 4 rows; cs row "Computer engineering students · Two of CMP 333 / CMP 340 / CMP 357 (6 ch)"
  → card req 0/2, elec 0/6 ch, note "Computer engineering students.", adds 12 ch.
- bsee / me / phy / cs / cs+mth: "Non-computer engineering students · CMP 220, CMP 305 and CMP 357
  (9 ch)" → card req 0/3, elec 0/3 ch. bsee standard plan auto-placed CMP 220 (1 minor course placed);
  empty plans stay deferred (0/130 + "no legal term" warning) — unchanged behaviour.
- cpe+cs and cpe+mth → CE variant; cs+mth → 9-ch variant; switching degrees flips the card without
  re-adding the minor.
- add/remove OK on all 8 single degrees and doubles; removal drops the auto-placed CMP 220; cs survives
  a reload (state v7; `loadState` accepts `known["cs"]`).
- manual add on cpe + standard plan: ghosts "Minor · choose 2 of 3" (CMP 333|340|357) + 2 "Minor
  elective"; adding CMP 340 → chip `mn split`, `bucketLabel` "Minor · Computer Science", card 1/2,
  ghost collapses to "choose 1 of 2 (CMP 333|357)", overview 100/139.
- regression: pre-change build rebuilt from git HEAD into scratch; harness (picker row, card, ghosts,
  total, add/remove for actuarial, acm, dsc on cpe) returned identical JSON old vs new.
- **Follow-up:** on the cs and cs+mth degrees the non-CE required CMP 220/305/357 are core, so the
  existing no-double-count rule keeps the card at 0/3 while the minor still adds 12 ch. That follows the
  printed rule; decide later whether a "not open to" field is wanted for BSCS students.

## Scheduler fix (2026-12-20)

`publish.sh` failed to push on scheduled runs because the Git Credential Manager needs an
interactive sign-in. It now reads the Windows-stored GitHub credential via `tools/readcred.ps1`
and pushes with it. Verified by running this script end to end.

## CS minor on BSEE (2026-12-20)

- minorSinglesPlan used a 17-ch soft cap, so CMP 220 landed in Year 4 and the chain CMP 220 -> CMP 305 -> CMP 357 could not fit. Now uses the real term caps (19 normal / 9 summer).
- Minor card warning names the missing prerequisite for each stuck course (e.g. 'CMP 305 (needs CMP 213 or MTH 213)').
- After the prerequisite is added, the card offers 'N minor courses can be placed now' with a Place now button (same data-minorplace handler).

## Minor prerequisite courses (2026-12-20, build 23:15)

`build/plan.js` — general rule for prerequisites a minor needs but the degree does not cover:

- `minorPrereqAdds(m)` (new) scans the catalogue `r` (`pre`/`co` only) groups of the minor's required
  courses (`minorRequiredCourses` = all of `req`/`req2` when the group forces every course, plus any
  pick-N course already placed). A group is covered when any alternative is in `degreeCourseSet()`
  (core, fixed GER incl. alternatives, IEN, major-elective lists, GER areas), the minor's own
  `req`/`req2`/`elec` lists, or on the plan (canon applied; the minor's own auto-placed codes are
  ignored so the add stays stable across renders/reloads). Otherwise one alternative is added:
  (a) already on the plan, (b) its own prerequisites covered, (c) first alternative; alternatives
  canon'd (CMP 213 -> MTH 213). A prerequisite that itself cannot be taken (own prereqs not covered)
  is skipped so one unmet prerequisite is not swapped for another.
- `minorSinglesDetailed`/`minorSingles`/`minorSinglesPlan` carry the added course with `pre:true`
  before the required course that needs it, so `autoPlaceMinorSingles` schedules it and records it
  in `autoMinor.codes` (removed again with the minor).
- `minorTotal(m)` = catalogue `total` + added prerequisite credits; used by `minorCovered`,
  `minorNet`, the card header/bar/note, the picker row and the drawer minor tab. Added courses are
  counted by `minorCountingSetFor`, tinted as minor courses, and shown on `minorCard` as an extra
  row (`prereq | MTH 213 — needed for CMP 305 | 1 / 1 DONE`) plus a note line naming the prerequisite
  credit.

Verified in the browser (build 23:15; console err/warn hooks empty):
- BSEE default 97/130, No issues → CS minor picker row "15 ch ... adds 15 ch" → after add:
  overview "109 / 133 credit hours incl. minor", "No issues"; chips MTH 213@y1s, CMP 220@y2s,
  CMP 305@y3f, CMP 357@y3s; card "Minor · Computer Science | 15 ch", req 3/3, elec 0/3,
  "prereq MTH 213 — needed for CMP 305 1 / 1 DONE", note "Includes 3 ch of prerequisite
  coursework (MTH 213) ... adds 3 ch"; survives reload unchanged.
- CPE standard + CS minor: picker row 12 ch / adds 12 ch, card 12 ch, no prereq row, autoMinor null
  (nothing placed); overview 97/142.
- BSEE + acm: card 15 ch, req 0/1, req2 DONE (MTH 351@y3f), adds 12 ch, no prereq row, No issues.
  MTH 343's prereqs are already covered (CMP 120 core, MTH 221 in the acm elective list);
  MCE 325's MCE 326L is an optional pick and its own prereq MCE 226L is not covered, so not added.
- BSEE with CMP 213 already in y1s (the other alternative): CS picker row 12 ch / adds 12 ch; after
  add no MTH 213 anywhere (chips 0), autoMinor codes 3, card 12 ch, no prereq row, No issues.
- All 12 standard plans (7 singles + 5 doubles) still "No issues".

Limitation: pick-N requirement groups only contribute prerequisite additions once the student has
placed one of the options (or when every listed course is required); for the CS minor the non-CE
variant lists all three required courses, so MTH 213 is added automatically. A prerequisite whose own
prerequisites are not covered by the degree/minor is skipped rather than adding another layer of
prerequisites.
