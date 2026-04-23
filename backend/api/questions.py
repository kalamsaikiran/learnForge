from fastapi import APIRouter, HTTPException
from db.database import get_connection
from services.question_gen import generate_mixed
from models.schemas import QuestionRequest
import json

router = APIRouter()


def _fmt(rows):
    out = []
    for r in rows:
        q = dict(r)
        if q.get("options") and isinstance(q["options"], str):
            try:
                q["options"] = json.loads(q["options"])
            except Exception:
                q["options"] = []
        out.append(q)
    return out


def _get_text(conn, doc_id: int) -> str:
    rows = conn.execute(
        "SELECT content FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)
    ).fetchall()
    return " ".join(r["content"] for r in rows)


@router.post("/questions")
async def create_questions(req: QuestionRequest):
    conn = get_connection()
    doc_ids = []
    if req.document_id:
        doc_ids = [req.document_id]
    elif req.session_id:
        rows = conn.execute(
            "SELECT id FROM documents WHERE session_id=? AND status='done'",
            (req.session_id,)
        ).fetchall()
        doc_ids = [r["id"] for r in rows]
    else:
        conn.close()
        raise HTTPException(400, "Provide document_id or session_id")

    if not doc_ids:
        conn.close()
        raise HTTPException(404, "No docs found")

    num = req.num_questions or 10
    inserted = []

    for doc_id in doc_ids:
        full_text = _get_text(conn, doc_id)
        if not full_text.strip():
            continue

        if req.topic:
            paras = [p for p in full_text.split("\n\n") if req.topic.lower() in p.lower()]
            full_text = " ".join(paras) if paras else full_text

        sample = full_text[:6000]
        # Always produce both MCQ and descriptive questions for each document.
        questions = generate_mixed(sample, num_mcq=num // 2 + num % 2, num_desc=num // 2)

        for q in questions:
            cur = conn.execute(
                "INSERT INTO questions (document_id, session_id, question_type, category, question_text, options, correct_answer, explanation, difficulty) VALUES (?,?,?,?,?,?,?,?,?)",
                (doc_id, req.session_id, q["question_type"], q.get("category", "conceptual"),
                 q["question_text"], json.dumps(q.get("options")),
                 q.get("correct_answer"), q.get("explanation"), q.get("difficulty", "medium"))
            )
            q["id"] = cur.lastrowid
            q["document_id"] = doc_id
            inserted.append(q)

    conn.commit()
    conn.close()
    return inserted


@router.get("/questions/{doc_id}")
async def get_questions(doc_id: int, question_type: str = None):
    conn = get_connection()
    if question_type:
        rows = conn.execute(
            "SELECT * FROM questions WHERE document_id=? AND question_type=?", (doc_id, question_type)
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM questions WHERE document_id=?", (doc_id,)).fetchall()
    conn.close()
    return _fmt(rows)
