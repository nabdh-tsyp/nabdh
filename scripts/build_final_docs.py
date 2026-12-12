"""Build docs/final/NABDH_Final_Report.pdf and NABDH_IEEE_Paper.pdf with headless Edge or Chrome.

The report's table of contents gets real page numbers in a second pass.

    python scripts/build_final_docs.py
"""
import re
import subprocess
import tempfile
import time
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
FINAL = ROOT / "docs" / "final"
BROWSERS = [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe", "google-chrome", "chromium"]


def browser():
    for b in BROWSERS:
        if Path(b).exists() or not b.startswith("C:"):
            return b
    raise SystemExit("needs Edge or Chrome")


def print_pdf(html: Path, pdf: Path):
    pdf.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as prof:
        subprocess.run([browser(), "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                        f"--user-data-dir={prof}", f"--print-to-pdf={pdf}", html.as_uri()], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        last = -1
        for _ in range(240):  # Edge may return before the PDF is written
            time.sleep(0.5)
            if pdf.exists() and pdf.stat().st_size == last > 0:
                return
            last = pdf.stat().st_size if pdf.exists() else -1
        raise SystemExit(f"no PDF for {html.name}")


def chapter_pages(pdf: Path, ids):
    doc = pymupdf.open(pdf)
    pages = {}
    for cid, title in ids:
        for i, page in enumerate(doc):
            if i < 3:
                continue
            for b in page.get_text("dict")["blocks"]:
                for line in b.get("lines", []):
                    for s in line["spans"]:
                        if s["size"] > 20 and s["text"].strip().startswith(title[:18]):
                            pages.setdefault(cid, i + 1)
    return pages


def build_report():
    html = FINAL / "report.html"
    src = html.read_text(encoding="utf8")
    ids = re.findall(r'<section class="chapter" id="(c\d+)">.*?<h1>(.*?)</h1>', src, re.S)
    out = FINAL / "NABDH_Final_Report.pdf"
    print_pdf(html, out)
    pages = chapter_pages(out, ids)
    new = re.sub(r'(<span class="p" data-for="(c\d+)">)\d*(</span>)',
                 lambda m: f"{m.group(1)}{pages.get(m.group(2), '')}{m.group(3)}", src)
    if new != src:
        html.write_text(new, encoding="utf8")
        print_pdf(html, out)
    print("report:", pymupdf.open(out).page_count, "pages", pages)


if __name__ == "__main__":
    build_report()
    print_pdf(FINAL / "paper.html", FINAL / "NABDH_IEEE_Paper.pdf")
    print("paper:", pymupdf.open(FINAL / "NABDH_IEEE_Paper.pdf").page_count, "pages")
