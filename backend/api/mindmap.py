from fastapi import APIRouter, HTTPException
from db.database import get_connection
from services.mindmap_gen import generate_mindmap
from models.schemas import MindmapRequest
import json

router = APIRouter()


def _get_text(conn, doc_id: int) -> str:
    rows = conn.execute(
        "SELECT content FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)
    ).fetchall()
    return " ".join(r["content"] for r in rows)


@router.post("/mindmap")
async def create_mindmap(req: MindmapRequest):
    conn = get_connection()
    doc_id = req.document_id

    if not doc_id and req.session_id:
        rows = conn.execute(
            "SELECT id, original_name FROM documents WHERE session_id=? AND status='done'",
            (req.session_id,)
        ).fetchall()
        if not rows:
            conn.close()
            raise HTTPException(404, "No docs found")
        texts = [_get_text(conn, r["id"]) for r in rows]
        full_text = " ".join(texts)
        doc_name = " + ".join(r["original_name"] for r in rows[:2])
        doc_id = rows[0]["id"]
    elif doc_id:
        full_text = _get_text(conn, doc_id)
        row = conn.execute(
            "SELECT original_name FROM documents WHERE id=?", (doc_id,)
        ).fetchone()
        doc_name = row["original_name"] if row else "Document"
    else:
        conn.close()
        raise HTTPException(400, "Provide document_id or session_id")

    mm = generate_mindmap(full_text[:5000], doc_name)

    conn.execute(
        "INSERT INTO mindmaps (document_id, session_id, data) VALUES (?,?,?)",
        (doc_id, req.session_id, json.dumps(mm))
    )
    conn.commit()
    conn.close()
    return {"document_id": doc_id, "data": mm}


@router.get("/mindmap/{doc_id}")
async def get_mindmap(doc_id: int):
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mindmaps WHERE document_id=? ORDER BY created_at DESC LIMIT 1",
        (doc_id,)
    ).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Mindmap not found. POST /mindmap to generate.")
    return {"document_id": doc_id, "data": json.loads(row["data"])}
