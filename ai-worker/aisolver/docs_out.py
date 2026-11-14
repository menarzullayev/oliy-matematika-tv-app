"""DOCX / PPTX writers and readers for the create mode.

Needs python-docx and python-pptx (pip install python-docx python-pptx; the server needs them too).
The readers exist so the caller can verify what was actually written (deterministic post-checks).
"""
from pathlib import Path

WORDS_PER_PAGE = 280   # 12 pt, 1.15 spacing, A4: a rough but stable estimate


def words(text: str) -> int:
    return len((text or "").split())


def estimate_pages(sections: list) -> float:
    """Pages a list of {heading, paragraphs, bullets} sections would take in a DOCX."""
    total = 0
    for s in sections:
        total += words(s.get("heading", "")) + 6          # a heading costs about a line and a half
        total += sum(words(p) for p in s.get("paragraphs", []))
        total += sum(words(b) + 3 for b in s.get("bullets", []))
    return total / WORDS_PER_PAGE


def write_docx(path, title: str, sections: list, banner: str = "", footer: str = "") -> Path:
    from docx import Document
    from docx.shared import Pt

    doc = Document()
    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(12)
    sec = doc.sections[0]
    if banner:
        sec.header.paragraphs[0].text = banner
    if footer:
        sec.footer.paragraphs[0].text = footer
    if banner:   # the banner is also the first body paragraph, so it cannot be missed on page one
        p = doc.add_paragraph()
        run = p.add_run(banner)
        run.bold = True
    doc.add_heading(title, level=0)
    for s in sections:
        if s.get("heading"):
            doc.add_heading(s["heading"], level=1)
        for para in s.get("paragraphs", []):
            doc.add_paragraph(para)
        for b in s.get("bullets", []):
            doc.add_paragraph(b, style="List Bullet")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(path))
    return path


def read_docx(path) -> dict:
    from docx import Document

    doc = Document(str(path))
    sec = doc.sections[0]
    return {
        "paragraphs": [p.text for p in doc.paragraphs],
        "header": " ".join(p.text for p in sec.header.paragraphs),
        "footer": " ".join(p.text for p in sec.footer.paragraphs),
    }


def write_pptx(path, title: str, slides: list, footer: str = "") -> Path:
    """slides: [{title, bullets[], notes}]. A title slide is added in front."""
    from pptx import Presentation
    from pptx.util import Pt

    prs = Presentation()
    first = prs.slides.add_slide(prs.slide_layouts[0])
    first.shapes.title.text = title
    if footer and len(first.placeholders) > 1:
        first.placeholders[1].text = footer
    for s in slides:
        sl = prs.slides.add_slide(prs.slide_layouts[1])
        sl.shapes.title.text = s.get("title", "")
        body = sl.placeholders[1].text_frame
        body.clear()
        for i, b in enumerate(s.get("bullets", [])):
            para = body.paragraphs[0] if i == 0 else body.add_paragraph()
            para.text = b
            para.font.size = Pt(22)
        if s.get("notes"):
            sl.notes_slide.notes_text_frame.text = s["notes"]
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(path))
    return path


def read_pptx(path) -> dict:
    from pptx import Presentation

    prs = Presentation(str(path))
    out = []
    for sl in prs.slides:
        texts = [sh.text_frame.text for sh in sl.shapes if sh.has_text_frame]
        out.append(texts)
    return {"slides": out, "count": len(out)}
