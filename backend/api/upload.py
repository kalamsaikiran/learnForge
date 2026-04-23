"""
upload.py – LearnForge
Fixes:
  - Chunked streaming upload (no RAM spike, no event-loop block)
  - HTTP response returns immediately after DB record is created
  - Background processing in thread pool (non-blocking)
  - 6 parallel worker threads
"""
import os, uuid, json, logging, asyncio
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from typing import List, Optional

from fastapi import APIRouter, UploadFile, File, HTTPException, Form
from db.database import get_connection
from core.extractor import extract, detect_type
from core.chunker import AdaptiveChunker

logger = logging.getLogger(__name__)
router = APIRouter()

UPLOAD_DIR  = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)
MAX_BYTES   = 200 * 1024 * 1024   # 200 MB
CHUNK_SIZE  = 256 * 1024          # 256 KB read chunks — never loads whole file into RAM

ALLOWED_EXT = {
    ".pdf", ".docx", ".doc", ".txt", ".md",
    ".pptx", ".ppt", ".mp4", ".mkv", ".avi", ".mov", ".webm",
}

_executor = ThreadPoolExecutor(max_workers=6, thread_name_prefix="doc-proc")

STATUS_PROGRESS = {
    "pending": 5, "extracting": 15, "chunking": 30, "summarizing": 50,
    "generating_questions": 65, "generating_flashcards": 75,
    "generating_mindmap": 85, "building_concept_graph": 93,
    "done": 100, "error": -1,
}


async def _stream_to_disk(upload: UploadFile, dest: str) -> int:
    """
    Stream uploaded file to disk in 256 KB chunks.
    Never holds the entire file in RAM.
    Never blocks the asyncio event loop.
    Returns total bytes written.
    """
    total = 0
    loop  = asyncio.get_event_loop()
    fp    = await loop.run_in_executor(None, open, dest, "wb")
    try:
        while True:
            chunk = await upload.read(CHUNK_SIZE)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_BYTES:
                await loop.run_in_executor(None, fp.close)
                os.unlink(dest)
                raise HTTPException(413, f"File too large (max 200 MB): {upload.filename}")
            await loop.run_in_executor(None, fp.write, chunk)
    finally:
        try:
            await loop.run_in_executor(None, fp.close)
        except Exception:
            pass
    return total


# ══════════════════════════════════════════════════════════════════════
#  Upload endpoint — returns IMMEDIATELY after saving files
# ══════════════════════════════════════════════════════════════════════
@router.post("/upload")
async def upload_documents(
    files: List[UploadFile] = File(...),
    session_id: Optional[str] = Form(None),
):
    if not files:
        raise HTTPException(400, "No files provided")

    sid     = session_id or uuid.uuid4().hex
    conn    = get_connection()
    doc_ids = []

    try:
        if not conn.execute("SELECT id FROM sessions WHERE id=?", (sid,)).fetchone():
            conn.execute("INSERT INTO sessions (id, name) VALUES (?,?)",
                         (sid, f"Session {sid[:8]}"))
            conn.commit()

        for file in files:
            if not file.filename:
                continue
            ext = Path(file.filename).suffix.lower()
            if ext not in ALLOWED_EXT:
                raise HTTPException(400, f"Unsupported type: {file.filename}")

            # Stream to disk — NO await file.read() — no RAM spike
            fname = f"{uuid.uuid4().hex}{ext}"
            fpath = os.path.join(UPLOAD_DIR, fname)
            fsize = await _stream_to_disk(file, fpath)

            if fsize == 0:
                if os.path.exists(fpath):
                    os.unlink(fpath)
                raise HTTPException(400, f"Empty file: {file.filename}")

            loop  = asyncio.get_event_loop()
            ftype = await loop.run_in_executor(None, detect_type, fpath)

            # Insert DB record as 'pending' RIGHT NOW — before any ML
            cur = conn.execute(
                "INSERT INTO documents "
                "(filename, original_name, file_type, file_size, status, session_id) "
                "VALUES (?,?,?,?,'pending',?)",
                (fname, file.filename, ftype, fsize, sid),
            )
            doc_id = cur.lastrowid
            doc_ids.append(doc_id)
            conn.commit()

            # Queue background processing (non-blocking)
            _executor.submit(_process_doc, doc_id, fpath, sid)
            logger.info(f"Queued doc {doc_id}: {file.filename} ({fsize/1024:.0f} KB)")

        # Update session doc list
        row = conn.execute("SELECT doc_ids FROM sessions WHERE id=?", (sid,)).fetchone()
        old = json.loads(row["doc_ids"]) if row and row["doc_ids"] else []
        conn.execute("UPDATE sessions SET doc_ids=? WHERE id=?",
                     (json.dumps(old + doc_ids), sid))
        conn.commit()

    finally:
        conn.close()

    return {
        "session_id": sid, "document_ids": doc_ids,
        "count": len(doc_ids), "status": "pending",
        "message": "Files saved. Processing started in background.",
    }


# ══════════════════════════════════════════════════════════════════════
#  Background processing pipeline
# ══════════════════════════════════════════════════════════════════════
def _process_doc(doc_id: int, filepath: str, session_id: str):
    conn   = get_connection()
    pages  = []
    total_words = 0

    try:
        _setstatus(conn, doc_id, "extracting")
        try:
            pages = extract(filepath)
        except Exception as e:
            logger.error(f"[{doc_id}] Extract failed: {e}")
        if not pages:
            pages = [{"page_number": 1, "content": "No extractable text.", "word_count": 0}]
        total_words = sum(p.get("word_count", 0) for p in pages)

        for p in pages:
            conn.execute(
                "INSERT INTO pages (document_id, page_number, content, word_count) VALUES (?,?,?,?)",
                (doc_id, p["page_number"], p["content"], p.get("word_count", 0)),
            )
        conn.execute(
            "UPDATE documents SET page_count=?, word_count=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
            (len(pages), total_words, doc_id),
        )
        conn.commit()
        logger.info(f"[{doc_id}] {len(pages)} pages, {total_words} words")

        _setstatus(conn, doc_id, "chunking")
        chunks = AdaptiveChunker.chunk(pages)
        for c in chunks:
            conn.execute(
                "INSERT INTO chunks "
                "(document_id, chunk_index, start_page, end_page, content, token_count) "
                "VALUES (?,?,?,?,?,?)",
                (doc_id, c["chunk_index"], c["start_page"],
                 c["end_page"], c["content"], c["token_count"]),
            )
        conn.commit()
        full_text = " ".join(p["content"] for p in pages)

        _setstatus(conn, doc_id, "summarizing")
        _do_summaries(conn, doc_id, session_id, chunks, full_text)

        _setstatus(conn, doc_id, "generating_questions")
        _do_questions(conn, doc_id, session_id, full_text)

        _setstatus(conn, doc_id, "generating_flashcards")
        _do_flashcards(conn, doc_id, session_id, full_text)

        _setstatus(conn, doc_id, "generating_mindmap")
        _do_mindmap(conn, doc_id, session_id, full_text)

        _setstatus(conn, doc_id, "building_concept_graph")
        _do_concepts(conn, doc_id, session_id, full_text)

        conn.execute(
            "UPDATE documents SET status='done', page_count=?, word_count=?, "
            "updated_at=CURRENT_TIMESTAMP WHERE id=?",
            (len(pages), total_words, doc_id),
        )
        conn.commit()
        logger.info(f"[Doc {doc_id}] ✓ done")

    except Exception as e:
        logger.error(f"[Doc {doc_id}] Fatal: {e}", exc_info=True)
        _safe_error(conn, doc_id, str(e))
    finally:
        try:
            conn.close()
        except Exception:
            pass


def _do_summaries(conn, doc_id, session_id, chunks, full_text):
    try:
        from services.summarizer import hierarchical_summarize, _extractive
        chunk_sums = []
        for c in chunks:
            s = _extractive(c["content"], "short")
            conn.execute("UPDATE chunks SET summary=? WHERE document_id=? AND chunk_index=?",
                         (s, doc_id, c["chunk_index"]))
            chunk_sums.append(s)
        conn.commit()
        for length in ["short", "medium", "detailed"]:
            src = chunk_sums if chunk_sums else [full_text[:3000]]
            s   = _call(lambda src=src, l=length: hierarchical_summarize(src, l),
                        default=_extractive(full_text, length))
            conn.execute(
                "INSERT INTO summaries (document_id, session_id, summary_type, length_type, content) "
                "VALUES (?,?,'full',?,?)",
                (doc_id, session_id, length, s),
            )
        conn.commit()
    except Exception as e:
        logger.warning(f"[{doc_id}] Summaries failed: {e}")


def _do_questions(conn, doc_id, session_id, full_text):
    try:
        from services.question_gen import generate_mcq, generate_descriptive
        sample = " ".join(full_text.split()[:5000])

        # Always generate BOTH types — guarantee at least 3 of each as floor
        mcqs   = _call(lambda: generate_mcq(sample, 8),  default=[])
        descs  = _call(lambda: generate_descriptive(sample, 4), default=[])

        # If either type is empty, retry with smaller asks
        if not mcqs:
            mcqs = _call(lambda: generate_mcq(sample, 4, "medium"), default=[])
        if not descs:
            descs = _call(lambda: generate_descriptive(sample, 3), default=[])

        # Hard floor: build basic fallback MCQs if still empty
        if not mcqs:
            from services.question_gen import _def_mcq
            mcqs = _def_mcq(sample, "medium")[:4]
        # Hard floor: build basic fallback descriptive if still empty
        if not descs:
            from services.question_gen import _fallback_desc
            descs = _fallback_desc(sample)[:3]

        all_q = mcqs + descs
        for q in all_q:
            conn.execute(
                "INSERT INTO questions "
                "(document_id, session_id, question_type, category, question_text, "
                "options, correct_answer, explanation, difficulty) VALUES (?,?,?,?,?,?,?,?,?)",
                (doc_id, session_id, q["question_type"],
                 q.get("category", "conceptual"), q["question_text"],
                 json.dumps(q.get("options")), q.get("correct_answer"),
                 q.get("explanation"), q.get("difficulty", "medium")),
            )
        conn.commit()
        logger.info(f"[{doc_id}] {len(mcqs)} MCQs + {len(descs)} descriptive questions")
    except Exception as e:
        logger.warning(f"[{doc_id}] Questions failed: {e}")


def _do_flashcards(conn, doc_id, session_id, full_text):
    try:
        from services.flashcard_gen import generate_flashcards
        cards = _call(lambda: generate_flashcards(full_text, 15), default=[])
        for card in cards:
            conn.execute(
                "INSERT INTO flashcards (document_id, session_id, front, back, category) VALUES (?,?,?,?,?)",
                (doc_id, session_id, card["front"], card["back"], card.get("category", "concept")),
            )
        conn.commit()
    except Exception as e:
        logger.warning(f"[{doc_id}] Flashcards failed: {e}")


def _do_mindmap(conn, doc_id, session_id, full_text):
    try:
        from services.mindmap_gen import generate_mindmap
        row      = conn.execute("SELECT original_name FROM documents WHERE id=?", (doc_id,)).fetchone()
        doc_name = row["original_name"] if row else "Document"
        mm = _call(lambda t=full_text[:4000], n=doc_name: generate_mindmap(t, n),
                   default={"root": doc_name, "branches": [], "relationships": [],
                            "metadata": {"total_branches":0,"total_subbranches":0,"total_leaves":0}})
        conn.execute("INSERT INTO mindmaps (document_id, session_id, data) VALUES (?,?,?)",
                     (doc_id, session_id, json.dumps(mm)))
        conn.commit()
    except Exception as e:
        logger.warning(f"[{doc_id}] Mindmap failed: {e}")


def _do_concepts(conn, doc_id, session_id, full_text):
    try:
        from services.concept_linker import extract_concepts, compute_concept_links
        concepts = _call(lambda: extract_concepts(full_text[:5000]), default=[])
        cids = []
        for c in concepts:
            cur = conn.execute(
                "INSERT INTO concepts (document_id, session_id, concept, concept_type, page_numbers, frequency) "
                "VALUES (?,?,?,?,?,?)",
                (doc_id, session_id, c["concept"], c.get("concept_type","concept"),
                 json.dumps(c.get("page_numbers",[])), c.get("frequency",1)),
            )
            cids.append(cur.lastrowid)
        conn.commit()
        if len(concepts) >= 2:
            links = _call(lambda: compute_concept_links(concepts, 0.65), default=[])
            for lnk in links[:30]:
                ai, bi = lnk["concept_a_idx"], lnk["concept_b_idx"]
                if ai < len(cids) and bi < len(cids):
                    conn.execute(
                        "INSERT INTO concept_links (concept_a_id, concept_b_id, similarity, relationship) VALUES (?,?,?,?)",
                        (cids[ai], cids[bi], lnk["similarity"], lnk["relationship"]),
                    )
            conn.commit()
    except Exception as e:
        logger.warning(f"[{doc_id}] Concepts failed: {e}")


def _setstatus(conn, doc_id, status):
    conn.execute("UPDATE documents SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                 (status, doc_id))
    conn.commit()


def _call(fn, default):
    try:
        r = fn()
        return r if r is not None else default
    except Exception as e:
        logger.debug(f"_call fallback: {e}")
        return default


def _safe_error(conn, doc_id, msg):
    try:
        conn.execute(
            "UPDATE documents SET status='error', error_message=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
            (msg[:500], doc_id))
        conn.commit()
    except Exception:
        pass


@router.get("/upload/status/{doc_id}")
async def upload_status(doc_id: int):
    conn = get_connection()
    row  = conn.execute(
        "SELECT id, status, page_count, word_count, original_name, error_message "
        "FROM documents WHERE id=?", (doc_id,)
    ).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Document not found")
    return {**dict(row), "progress": STATUS_PROGRESS.get(row["status"], 0)}


@router.get("/sessions")
async def get_sessions():
    conn = get_connection()
    rows = conn.execute("SELECT * FROM sessions ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.get("/sessions/{sid}")
async def get_session(sid: str):
    conn = get_connection()
    sess = conn.execute("SELECT * FROM sessions WHERE id=?", (sid,)).fetchone()
    if not sess:
        conn.close()
        raise HTTPException(404, "Session not found")
    docs = conn.execute("SELECT * FROM documents WHERE session_id=?", (sid,)).fetchall()
    conn.close()
    return {**dict(sess), "documents": [dict(d) for d in docs]}
