# AUS double-major rules — brief for the planner data model

**Sources.** [CAT] = AUS *Undergraduate Catalog 2026–2027*, local `C:\Users\Taha\Desktop\AUS\AUS Catalogue.pdf`. Page numbers are **printed** page numbers, verified against the running footer; printed page = PDF file page − 23. [WEB] = aus.edu catalogue PDFs (2025–26, 2024–25) and Registrar's Services page. [FORM] = AUS *Minor/Double Major Form* (aus.edu PDF, Feb 2024). Every rule below was read directly from [CAT] and cross-checked against [WEB] where a second edition exists.

## Rules

| # | Rule | Source says | Cite | Conf |
|---|---|---|---|---|
| 1 | Number of majors | "Students could choose to specialize in a maximum of two majors" | CAT p.32 | High |
| 2 | Declaration | Minor/Double Major Form → associate dean (UG studies) of the college housing the **second** major → Registrar by end of Add/Drop of the following term. Seniors: by end of week 10 of the semester preceding graduation | CAT p.33; [FORM] (signatures: HoD + Associate Dean of second major) | High |
| 3 | Eligibility | Good academic standing (CGPA ≥ 2.00) **and** "must meet the specific requirements for acceptance to the second major" | CAT p.33, p.38 | High |
| 4 | Primary major | One major designated primary; "rights and responsibilities are the same in both"; primary advisor is the registration advisor | CAT p.33 | High |
| 5 | Graduation test | "satisfy all of the graduation requirements of the degree programs of the two majors requested" | CAT p.41 | High |
| 6 | Double counting | "Some courses may be counted toward the fulfillment of both degree programs' graduation requirements" — **no cap, no category list, no minimum-unique-credit figure** | CAT p.41 | High text / Low scope |
| 7 | Catalog of record | "The catalog in effect for the student's primary major will be followed for the degree audit of **both** degree programs" | CAT p.41 | High |
| 8 | Per-major distinctiveness | Each degree program: ≥36 credit hours "specific to the major and distinctive to the major subject area" | CAT p.41 | High |
| 9 | Core GER (15 cr) | "cannot be counted towards other general education requirements **or other degree program requirements**" | CAT p.41 | High |
| 10 | Non-core GER (21 cr) | "may also meet major requirements"; credit "counted only once" | CAT p.41 | High |
| 11 | IEN 301 (3 cr) | "cannot be counted towards other degree program graduation requirements" | CAT p.41 | High |
| 12 | Free electives | ≥2 courses / 6 cr minimum; programs may require more; colleges may exclude courses | CAT p.42 | High |
| 13 | Award | Degree of the **primary major only**, second major noted on diploma and Attestation Certificate; transcript lists all majors. Not two diplomas | CAT p.33, p.43 | High |
| 14 | Residency | Last semester in residence; ≥36 cr of 300/400-level at AUS; transfers ≥50% of degree credits. Summer/winter abroad does not count | CAT p.42 | High |
| 15 | Duration | All requirements within 8 years of admission, "inclusive of any leave" | CAT p.42 | High |
| 16 | Load | 15–19 cr/semester; max 19; >16 cr incurs supplemental fee; 7 cr per six-week summer. Overload 22 cr only in the graduation semester (or preceding semester if only internship remains), senior + good standing + dean approval | CAT p.25–26 | High |
| 17 | Minor alongside | Up to two; not in own major field; ≥12 cr of the minor must not double count with core/major/major electives/concentration/GER; free electives **may** double count; 50% residency, ≥6 cr of 300+ in residence, 2.00 minor GPA | CAT p.34, p.42 | High |

## ME + Physics specifics (CAT p.139–140, p.101–102)

- **BSME 130 cr** = 38 GER + 3 IEN 301 + 71 major (incl. NGN 397, ≥8 weeks) + 12 major electives + 6 free. Min CGPA 2.00. Capstone: **MCE 490 + MCE 491**.
- **BSPHY 120 cr** = 41 GER + 3 IEN 301 + 46 major (incl. PHY 397 internship) + 15 major electives + 15 free. Min CGPA 2.00. Capstone: **PHY 491**. PHY 492 is an elective only.
- Physics major electives: ≥9 cr from the PHY list, **≤6 cr from "related areas" including MCE** (p.102). ME major electives are a closed MCE/ASE/ELE/ISM/SFE list — **no PHY courses** (p.140).
- Verified course-level sums (app `catalog` credits): ME major = 71 exactly; PHY major = 46 exactly (PHY 397 = 0 cr, PHY 400L = 2 cr).

**Union total: 199 cr** = 250 additive − 51 shared (15 core GER + 11: CHM 101, CHM 101L, PHY 101, PHY 101L, MTH 103 + 9 communication + 10 major core: MTH 203, MTH 225, PHY 102, PHY 102L + 3 MTH 104 + 3 IEN 301). Floor 193 if the 6-cr Physics related-area allowance is filled with ME electives. **≥11 regular terms at the 19-cr ceiling** (10 × 19 = 190 < 199), more if summer terms are used since they cap lower (7 cr per six-week term). Four years is impossible.

## Data-model checklist, in binding order

1. **Eligibility gate** — CGPA ≥ 2.00 plus the second major's own admission test. Physics: CGPA 2.00 and PHY 101/PHY 102 average ≥ 2.00 (p.101). ME: capacity-ranked by academic achievement (p.139).
2. **Catalog lock** — one `catalog_year` drives both requirement sets. Never mix.
3. **Two independent requirement sets** — do not merge into one list. Each keeps its own total and its own capstone.
4. **Distinctiveness floor** — ≥36 cr distinctive to each major.
5. **Overlap matrix** (hard): core GER ↮ major; IEN 301 ↮ anything. (allowed): non-core GER ↔ major; major ↔ major; free ↔ minor. (undefined): free ↔ other major; major elective ↔ other major elective beyond the 6-cr Physics allowance.
6. **Count credit once** in the union total.
7. **Term capacity** — 19 cr cap; 22 only in the final term; 5 courses in year 1; probation 16 then 13.
8. **≤8 years**; 11 terms minimum.
9. **Residency** — last semester, 36 cr of 300/400 at AUS.
10. **Declaration deadline** — week 10 of the penultimate semester.
11. **Minor** — ≤2, not in either major field, ≥12 unique cr.
12. **Graduation** — CGPA 2.00, good standing, both programs complete.

## Contradictions and ambiguities

- **"Some courses" is undefined.** p.41 permits double counting with no cap, while p.41 also demands 36 credits "distinctive to the major". The two rules are unreconciled. This is the single biggest modelling risk: the true minimum could be 193, 199, or lower if a course required by ME is accepted as a Physics free elective.
- **Free electives.** The catalog explicitly lets free electives double count toward a *minor* (p.42) but says nothing about the *other major*. Silence, not prohibition.
- **Minor in "his/her major field"** is singular (p.34) — silent on whether it covers both majors.
- **First-year "five courses"** (p.26) conflicts with the published BSME first-year sequence, which lists 7 course entries including two labs (p.141).
- **Declaration deadline changed between editions.** 2024–25: "last day of the 12th week of classes." 2025–26 and 2026–27: Registrar deadline is end of Add/Drop of the following term, with no 12th-week rule. Deadlines must be keyed to catalog year.

## Unresolved

- Whether a second major in another college needs anything beyond the standard form. No restriction and no affirmative permission found — treat as permitted, unconfirmed.
- Whether declaring Physics as a second major triggers Physics' "transferring into the program" admission test or only the general good-standing test.
- Whether the 36-credit distinctiveness floor is audited per major in a double.
- No catalog or web page states a minimum total credit figure for any double major. 199 is computed, not quoted.
