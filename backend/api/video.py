from fastapi import APIRouter, HTTPException, BackgroundTasks
from db.database import get_connection
from services.video_service import extract_transcript_from_url, split_transcript_to_pages
from services.summarizer import summarize_text, hierarchical_summarize, extract_key_topics
from services.concept_linker import extract_concepts, compute_concept_links
from services.question_gen import generate_mcq
from services.flashcard_gen import generate_flashcards
from models.schemas import VideoRequest
from core.chunker import AdaptiveChunker
import json, uuid

router = APIRouter()


@router.post("/video")
async def process_video_url(req: VideoRequest, background_tasks: BackgroundTasks):
    """Process a video URL: transcribe → summarize → topics → insights."""
    if not req.url or not req.url.startswith("http"):
        raise HTTPException(400, "Provide a valid HTTP video URL")

    conn = get_connection()
    cur = conn.execute(
        "INSERT INTO video_sources (url, status) VALUES (?, 'processing')",
        (req.url,)
    )
    video_id = cur.lastrowid
    conn.commit()
    conn.close()

    background_tasks.add_task(_process_video, video_id, req.url, req.session_id)
    return {"video_id": video_id, "status": "processing", "url": req.url}


@router.get("/video/status/{video_id}")
async def video_status(video_id: int):
    conn = get_connection()
    row = conn.execute("SELECT * FROM video_sources WHERE id=?", (video_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Video not found")
    return dict(row)


@router.get("/video/{video_id}/summary")
async def video_summary(video_id: int, length: str = "medium"):
    conn = get_connection()
    row = conn.execute("SELECT * FROM video_sources WHERE id=?", (video_id,)).fetchone()
    if not row or row["status"] != "done":
        conn.close()
        raise HTTPException(404, "Video not ready")

    transcript = row["transcript"]
    summary = summarize_text(transcript, length)
    topics = extract_key_topics(transcript, n=8)
    insights = _extract_insights(transcript)

    conn.close()
    return {
        "video_id": video_id,
        "title": row["title"],
        "duration": row["duration"],
        "summary": summary,
        "key_topics": topics,
        "insights": insights,
        "length": length,
    }


@router.get("/video/{video_id}/transcript")
async def video_transcript(video_id: int):
    conn = get_connection()
    row = conn.execute("SELECT title, transcript, duration FROM video_sources WHERE id=?", (video_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Not found")
    return dict(row)


@router.get("/videos")
async def list_videos():
    conn = get_connection()
    rows = conn.execute("SELECT id, url, title, status, duration, created_at FROM video_sources ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


async def _process_video(video_id: int, url: str, session_id: str):
    import asyncio
    conn = get_connection()
    try:
        # Run blocking transcript extraction in a thread — never block the event loop
        loop   = asyncio.get_event_loop()
        result = await loop.run_in_executor(None, extract_transcript_from_url, url)
        transcript = result["transcript"]
        title = result.get("title", "Video")
        duration = result.get("duration", 0)

        conn.execute(
            "UPDATE video_sources SET transcript=?, title=?, duration=?, status='done' WHERE id=?",
            (transcript, title, duration, video_id)
        )
        conn.commit()

        # Create a document record for this video transcript
        pages = split_transcript_to_pages(transcript)
        doc_cur = conn.execute(
            "INSERT INTO documents (filename, original_name, file_type, page_count, word_count, status, session_id) VALUES (?,?,'video',?,?,'done',?)",
            (f"video_{video_id}", title, len(pages), len(transcript.split()), session_id)
        )
        doc_id = doc_cur.lastrowid

        for p in pages:
            conn.execute(
                "INSERT INTO pages (document_id, page_number, content, word_count) VALUES (?,?,?,?)",
                (doc_id, p["page_number"], p["content"], p["word_count"])
            )

        chunks = AdaptiveChunker.chunk(pages)
        chunk_summaries = []
        for c in chunks:
            s = summarize_text(c["content"], "short")
            conn.execute(
                "INSERT INTO chunks (document_id, chunk_index, start_page, end_page, content, token_count, summary) VALUES (?,?,?,?,?,?,?)",
                (doc_id, c["chunk_index"], c["start_page"], c["end_page"], c["content"], c["token_count"], s)
            )
            chunk_summaries.append(s)

        for length in ["short", "medium", "detailed"]:
            full_s = hierarchical_summarize(chunk_summaries, length)
            conn.execute(
                "INSERT INTO summaries (document_id, session_id, summary_type, length_type, content) VALUES (?,?,'full',?,?)",
                (doc_id, session_id, length, full_s)
            )

        conn.execute(
            "UPDATE video_sources SET document_id=? WHERE id=?", (doc_id, video_id)
        )
        conn.commit()

    except Exception as e:
        import logging
        logging.getLogger(__name__).error(f"Video {video_id} failed: {e}", exc_info=True)
        # Store the real error message so the frontend can display it
        err_msg = str(e)[:500]
        conn.execute(
            "UPDATE video_sources SET status='error', error_message=? WHERE id=?",
            (err_msg, video_id)
        )
        conn.commit()
    finally:
        conn.close()


def _extract_insights(transcript: str) -> list:
    """Extract key insights as bullet points from transcript."""
    import re
    sents = [s.strip() for s in re.split(r'(?<=[.!?])\s+', transcript) if len(s.strip()) > 40]
    # Score by length and position (earlier = more likely intro/key point)
    scored = sorted(enumerate(sents), key=lambda x: len(x[1]), reverse=True)
    top = [sents[i] for i, _ in scored[:6]]
    # Sort by original order
    return [s for s in sents if s in set(top)][:6]
