"""Extract the raw prerequisite sentence of every catalog course from the
AUS Undergraduate Catalog PDF.

The PDF course descriptions are laid out in three columns.  We read each page
with PyMuPDF, sort blocks into column order (col 1 -> 2 -> 3), strip running
headers/footers, then locate every course header by matching the code + title
against plan_data.json (so the tuple "(3-1-3)." that follows the title is
verified) and take the first "Prerequisite..." sentence before the next
course header.

Output: build/scripts/catalog_pr.json  {code: "Prerequisite: ..."}
Usage:  python build/scripts/extract_catalog_pr.py [path/to/catalogue.pdf]
"""
import json
import os
import re
import sys

try:
    import fitz  # PyMuPDF
except ImportError:  # pragma: no cover
    from pymupdf import fitz  # type: ignore

BASE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.dirname(BASE)
DEFAULT_PDF = os.environ.get(
    "AUS_CATALOG_PDF", r"C:\Users\Taha\Desktop\AUS\AUS Catalogue.pdf"
)

HEADER_NOISE = (
    "undergraduate course descriptions",
    "undergraduate catalog 2026",
    "american university of sharjah",
)


def page_text(doc, pno):
    page = doc[pno - 1]
    blocks = page.get_text("blocks")
    width = page.rect.width
    cols = [[], [], []]
    for b in blocks:
        x0, y0, x1, y1, txt = b[0], b[1], b[2], b[3], b[4]
        t = re.sub(r"\s+", " ", txt).strip()
        tl = t.lower()
        if not t or re.fullmatch(r"\d{1,3}", t):
            continue
        if any(h in tl for h in HEADER_NOISE):
            continue
        if re.fullmatch(r"college of [a-z& ]+", tl):
            continue
        col = min(2, max(0, int(((x0 + x1) / 2) / (width / 3))))
        cols[col].append((y0, x0, t))
    return " ".join(
        " ".join(t for _, _, t in sorted(col)) for col in cols
    ).strip()


def extract(pdf_path, catalog):
    doc = fitz.open(pdf_path)
    full = [page_text(doc, i) for i in range(1, len(doc) + 1)]
    alltxt = re.sub(r"\s+", " ", " ".join(full))

    headers = []
    for code, rec in catalog.items():
        title = re.sub(r"\s+", " ", rec.get("t", "")).strip()
        if not title or title == code:
            continue
        esc_title = re.escape(title).replace(r"\ ", r"\s+")
        esc_title = esc_title.replace(r"\-", "[-\\u2010-\\u2015]")
        pat = re.compile(
            r"(?<![A-Z0-9])"
            + re.escape(code).replace(r"\ ", r"\s+")
            + r"\s+"
            + esc_title
            + r"\s*\((\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})\)\s*\."
        )
        for m in pat.finditer(alltxt):
            headers.append((m.start(), m.end(), code))
    headers.sort()

    # boundary of the next course description (any code + title + (x-y-z).)
    nxt = re.compile(
        r"(?<![A-Z0-9])[A-Z]{2,4} \d{3}[A-Z]? [A-Z(][^()]{1,160}?"
        r"\(\d{1,2}\s*-\s*\d{1,2}\s*-\s*\d{1,2}\)\s*\."
    )
    pr_re = re.compile(
        r"Prerequisites?\s*(?:/\s*concurrents?)?\s*:?\s*[^.]*\."
    )
    out = {}
    for st, en, code in headers:
        if code in out:
            continue
        m = nxt.search(alltxt, en)
        end = m.start() if m else en + 2000
        seg = alltxt[en:end]
        pm = pr_re.search(seg)
        if pm:
            out[code] = re.sub(r"\s+", " ", pm.group(0)).strip()
    return out


def main():
    pdf_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_PDF
    data = json.load(
        open(os.path.join(BUILD, "plan_data.json"), encoding="utf-8")
    )
    prs = extract(pdf_path, data["catalog"])
    out_path = os.path.join(BASE, "catalog_pr.json")
    json.dump(prs, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"extracted {len(prs)} prerequisite sentences -> {out_path}")


if __name__ == "__main__":
    main()
