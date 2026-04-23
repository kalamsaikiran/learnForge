from fastapi import APIRouter, HTTPException
from db.database import get_connection
from services.summarizer import (
    summarize_text, hierarchical_summarize,
    multi_doc_summarize, topic_summarize, extract_key_topics, _extractive
)
from models.schemas import (
    SummarizeFullRequest, SummarizeTopicRequest,
    SummarizePageRequest, SummarizeChunkRequest
)
import json, logging

router = APIRouter()
logger = logging.getLogger(__name__)


def _page_text(conn, doc_id: int) -> str:
    rows = conn.execute(
        "SELECT content FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)
    ).fetchall()
    return "\n\n".join(r["content"] for r in rows)


# ── Full summary ──────────────────────────────────────────────────────
@router.post("/summarize/full")
async def summarize_full(req: SummarizeFullRequest):
    length = req.length or "medium"
    conn   = get_connection()

    # Session (multi-doc) summary
    if req.session_id and not req.document_id:
        cached = conn.execute(
            "SELECT content FROM summaries "
            "WHERE session_id=? AND summary_type='full' AND length_type=? AND document_id IS NULL",
            (req.session_id, length)
        ).fetchone()
        if cached:
            conn.close()
            return {"summary_type":"full","length":length,"content":cached["content"],"cached":True}

        doc_rows = conn.execute(
            "SELECT id, original_name FROM documents WHERE session_id=? AND status='done'",
            (req.session_id,)
        ).fetchall()
        if not doc_rows:
            conn.close()
            raise HTTPException(404, "No processed documents in session")

        docs_data = [{"id":d["id"],"name":d["original_name"],"text":_page_text(conn,d["id"])}
                     for d in doc_rows]
        result  = multi_doc_summarize(docs_data, length)
        overall = result["overall"]

        conn.execute(
            "INSERT INTO summaries (session_id, summary_type, length_type, content) VALUES (?,'full',?,?)",
            (req.session_id, length, overall)
        )
        conn.commit(); conn.close()
        return {"summary_type":"full","length":length,"content":overall,
                "per_doc":result["per_doc"],"cached":False}

    # Single doc summary
    if not req.document_id:
        raise HTTPException(400, "Provide document_id or session_id")

    cached = conn.execute(
        "SELECT content FROM summaries WHERE document_id=? AND summary_type='full' AND length_type=?",
        (req.document_id, length)
    ).fetchone()
    if cached:
        conn.close()
        return {"summary_type":"full","length":length,"content":cached["content"],"cached":True}

    chunks = conn.execute(
        "SELECT summary, content FROM chunks WHERE document_id=? ORDER BY chunk_index",
        (req.document_id,)
    ).fetchall()
    texts = [c["summary"] or c["content"] for c in chunks]
    if not texts:
        texts = [_page_text(conn, req.document_id)]

    summary = hierarchical_summarize(texts, length)
    conn.execute(
        "INSERT INTO summaries (document_id, summary_type, length_type, content) VALUES (?,'full',?,?)",
        (req.document_id, length, summary)
    )
    conn.commit(); conn.close()
    return {"summary_type":"full","length":length,"content":summary,"cached":False}


# ── Topic summary — NEVER cached, always fresh ────────────────────────
@router.post("/summarize/topic")
async def summarize_topic_ep(req: SummarizeTopicRequest):
    """
    Returns topic-specific summary using TF-IDF sentence scoring.
    Always instant: extractive baseline guaranteed even if LLM unavailable.
    Never cached: each call always runs fresh, guaranteeing unique results per topic.
    """
    length = req.length or "medium"
    topic  = (req.topic or "").strip()
    if not topic:
        raise HTTPException(400, "topic is required")

    conn   = get_connection()
    doc_id = req.document_id

    full_text = ""
    if req.session_id and not doc_id:
        rows = conn.execute(
            "SELECT id FROM documents WHERE session_id=? AND status='done'",
            (req.session_id,)
        ).fetchall()
        if not rows:
            conn.close()
            raise HTTPException(404, "No processed documents found in this session")

        texts = []
        for row in rows:
            pages = conn.execute(
                "SELECT content FROM pages WHERE document_id=? ORDER BY page_number",
                (row["id"],)
            ).fetchall()
            if pages:
                texts.append("\n\n".join(p["content"] for p in pages))
        conn.close()
        if not texts:
            raise HTTPException(404, "No page content found in this session")
        full_text = "\n\n".join(texts)
    else:
        if not doc_id:
            conn.close()
            raise HTTPException(400, "Provide document_id or session_id with a processed document")
        pages = conn.execute(
            "SELECT content FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)
        ).fetchall()
        conn.close()
        if not pages:
            raise HTTPException(404, "No page content found for this document")
        full_text = "\n\n".join(p["content"] for p in pages)

    # topic_summarize: always instant (extractive), LLM enhances if available
    summary = topic_summarize(full_text, topic, length)

    return {"summary_type":"topic","topic":topic,"length":length,"content":summary,"cached":False}


# ── Page summary ──────────────────────────────────────────────────────
@router.post("/summarize/page")
async def summarize_page(req: SummarizePageRequest):
    conn = get_connection()
    row  = conn.execute(
        "SELECT content, summary FROM pages WHERE document_id=? AND page_number=?",
        (req.document_id, req.page_number)
    ).fetchone()
    if not row:
        conn.close(); raise HTTPException(404, "Page not found")
    if row["summary"]:
        conn.close()
        return {"page_number":req.page_number,"summary":row["summary"],"cached":True}
    # Use extractive (instant) for page summaries
    summary = _extractive(row["content"], "short")
    conn.execute("UPDATE pages SET summary=? WHERE document_id=? AND page_number=?",
                 (summary, req.document_id, req.page_number))
    conn.commit(); conn.close()
    return {"page_number":req.page_number,"summary":summary,"cached":False}


# ── Chunk summaries ───────────────────────────────────────────────────
@router.post("/summarize/chunk")
async def summarize_chunks(req: SummarizeChunkRequest):
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM chunks WHERE document_id=? ORDER BY chunk_index",
        (req.document_id,)
    ).fetchall() if req.chunk_index is None else conn.execute(
        "SELECT * FROM chunks WHERE document_id=? AND chunk_index=?",
        (req.document_id, req.chunk_index)
    ).fetchall()

    results = []
    for row in rows:
        s = row["summary"]
        if not s:
            s = _extractive(row["content"], "medium")
            conn.execute("UPDATE chunks SET summary=? WHERE id=?", (s, row["id"]))
        results.append({"chunk_index":row["chunk_index"],"summary":s,
                        "start_page":row["start_page"],"end_page":row["end_page"]})
    conn.commit(); conn.close()
    return results


# ── Get stored summaries ──────────────────────────────────────────────
@router.get("/summaries/{doc_id}")
async def get_summaries(doc_id: int):
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM summaries WHERE document_id=? ORDER BY created_at", (doc_id,)
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


# ── Topics list ───────────────────────────────────────────────────────
@router.get("/topics/{doc_id}")
async def get_topics(doc_id: int):
    conn  = get_connection()
    pages = conn.execute("SELECT content FROM pages WHERE document_id=?", (doc_id,)).fetchall()
    text  = " ".join(p["content"] for p in pages)
    conn.close()
    return {"topics": extract_key_topics(text, n=15)}
