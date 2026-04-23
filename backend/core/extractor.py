import os
import re
import logging
from typing import List, Dict, Any
from pathlib import Path

logger = logging.getLogger(__name__)

SUPPORTED = {
    "pdf": [".pdf"],
    "docx": [".docx", ".doc"],
    "txt": [".txt", ".md", ".rst"],
    "pptx": [".pptx", ".ppt"],
    "video": [".mp4", ".mkv", ".avi", ".mov", ".webm", ".m4v"],
}


def detect_type(filepath: str) -> str:
    ext = Path(filepath).suffix.lower()
    for ftype, exts in SUPPORTED.items():
        if ext in exts:
            return ftype
    raise ValueError(f"Unsupported: {ext}")


def extract(filepath: str) -> List[Dict[str, Any]]:
    ftype = detect_type(filepath)
    fn = {
        "pdf": _pdf, "docx": _docx,
        "txt": _txt, "pptx": _pptx, "video": _video
    }[ftype]
    return fn(filepath)


def _pdf(path: str) -> List[Dict]:
    pages = []
    try:
        import pdfplumber
        with pdfplumber.open(path) as pdf:
            for i, page in enumerate(pdf.pages, 1):
                text = page.extract_text() or ""
                # Also extract tables
                tables = page.extract_tables()
                for t in tables:
                    for row in t:
                        text += " | ".join([c or "" for c in row]) + "\n"
                text = _clean(text)
                if text.strip():
                    pages.append({"page_number": i, "content": text, "word_count": len(text.split())})
    except ImportError:
        try:
            import fitz
            doc = fitz.open(path)
            for i, page in enumerate(doc, 1):
                text = _clean(page.get_text())
                if text.strip():
                    pages.append({"page_number": i, "content": text, "word_count": len(text.split())})
            doc.close()
        except ImportError:
            raise RuntimeError("Install pdfplumber: pip install pdfplumber")
    return pages


def _docx(path: str) -> List[Dict]:
    try:
        from docx import Document
    except ImportError:
        raise RuntimeError("pip install python-docx")

    doc = Document(path)
    sections, cur = [], []

    for para in doc.paragraphs:
        txt = para.text.strip()
        if not txt:
            continue
        # Detect headings as section breaks
        if para.style.name.startswith("Heading") and cur:
            sections.append("\n".join(cur))
            cur = [txt]
        else:
            cur.append(txt)
            if len(cur) >= 25:
                sections.append("\n".join(cur))
                cur = []

    if cur:
        sections.append("\n".join(cur))

    # Tables
    for table in doc.tables:
        rows = []
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                rows.append(" | ".join(cells))
        if rows:
            sections.append("\n".join(rows))

    return [
        {"page_number": i + 1, "content": _clean(s), "word_count": len(s.split())}
        for i, s in enumerate(sections) if s.strip()
    ] or [{"page_number": 1, "content": "No content.", "word_count": 0}]


def _txt(path: str) -> List[Dict]:
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        text = f.read()

    # Split on double newlines (paragraphs) first
    paras = [p.strip() for p in re.split(r'\n{2,}', text) if p.strip()]
    pages, buf, wc = [], [], 0
    for p in paras:
        buf.append(p)
        wc += len(p.split())
        if wc >= 500:
            pages.append({"page_number": len(pages)+1, "content": _clean("\n\n".join(buf)), "word_count": wc})
            buf, wc = [], 0
    if buf:
        pages.append({"page_number": len(pages)+1, "content": _clean("\n\n".join(buf)), "word_count": wc})
    return pages or [{"page_number": 1, "content": text, "word_count": len(text.split())}]


def _pptx(path: str) -> List[Dict]:
    try:
        from pptx import Presentation
        from pptx.util import Inches
    except ImportError:
        raise RuntimeError("pip install python-pptx")

    prs = Presentation(path)
    pages = []
    for i, slide in enumerate(prs.slides, 1):
        parts = []
        # Title first
        if slide.shapes.title and slide.shapes.title.text.strip():
            parts.append(f"## {slide.shapes.title.text.strip()}")
        for shape in slide.shapes:
            if shape == slide.shapes.title:
                continue
            if hasattr(shape, "text") and shape.text.strip():
                parts.append(shape.text.strip())
            # Tables in slides
            if shape.shape_type == 19:  # TABLE
                try:
                    for row in shape.table.rows:
                        cells = [c.text.strip() for c in row.cells if c.text.strip()]
                        if cells:
                            parts.append(" | ".join(cells))
                except Exception:
                    pass
        if parts:
            text = _clean("\n".join(parts))
            pages.append({"page_number": i, "content": text, "word_count": len(text.split())})
    return pages or [{"page_number": 1, "content": "No slides.", "word_count": 0}]


def _video(path: str) -> List[Dict]:
    import tempfile
    audio = None
    try:
        audio = _extract_audio(path)
        transcript = _transcribe(audio)
        if not transcript:
            return [{"page_number": 1, "content": "No speech detected.", "word_count": 0}]
        words = transcript.split()
        chunk_size = 400
        pages = []
        for i in range(0, len(words), chunk_size):
            chunk = " ".join(words[i:i+chunk_size])
            pages.append({
                "page_number": len(pages)+1,
                "content": f"[Transcript segment {len(pages)+1}]\n{_clean(chunk)}",
                "word_count": len(chunk.split())
            })
        return pages
    finally:
        if audio and os.path.exists(audio):
            os.unlink(audio)


def _extract_audio(video_path: str) -> str:
    import subprocess, tempfile
    out = tempfile.mktemp(suffix=".wav")
    cmd = ["ffmpeg", "-i", video_path, "-ar", "16000", "-ac", "1", "-f", "wav", out, "-y", "-loglevel", "quiet"]
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg failed")
    return out


def _transcribe(audio_path: str) -> str:
    try:
        import whisper
        model = whisper.load_model("base")
        result = model.transcribe(audio_path)
        return result.get("text", "")
    except ImportError:
        raise RuntimeError("pip install openai-whisper")


def _clean(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r'\n{3,}', '\n\n', text)
    text = re.sub(r'[ \t]{2,}', ' ', text)
    text = re.sub(r'[^\x09\x0A\x0D\x20-\x7E\u00A0-\uFFFF]', '', text)
    return text.strip()
