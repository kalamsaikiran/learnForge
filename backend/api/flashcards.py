from fastapi import APIRouter, HTTPException
from db.database import get_connection
from services.flashcard_gen import generate_flashcards
from models.schemas import FlashcardRequest

router = APIRouter()


def _get_text(conn, doc_id: int) -> str:
    rows = conn.execute(
        "SELECT content FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)
    ).fetchall()
    return " ".join(r["content"] for r in rows)


@router.post("/flashcards")
async def create_flashcards(req: FlashcardRequest):
    conn = get_connection()
    doc_id = req.document_id

    if not doc_id and req.session_id:
        rows = conn.execute(
            "SELECT id FROM documents WHERE session_id=? AND status='done'", (req.session_id,)
        ).fetchall()
        if not rows:
            conn.close()
            raise HTTPException(404, "No docs found")
        texts = [_get_text(conn, r["id"]) for r in rows]
        full_text = " ".join(texts)
        doc_id = rows[0]["id"]
    elif doc_id:
        full_text = _get_text(conn, doc_id)
    else:
        conn.close()
        raise HTTPException(400, "Provide document_id or session_id")

    cards = generate_flashcards(full_text, req.num_cards or 20, req.topic)

    inserted = []
    for card in cards:
        cur = conn.execute(
            "INSERT INTO flashcards (document_id, session_id, front, back, category, topic) VALUES (?,?,?,?,?,?)",
            (doc_id, req.session_id, card["front"], card["back"],
             card.get("category", "concept"), card.get("topic"))
        )
        card["id"] = cur.lastrowid
        card["document_id"] = doc_id
        inserted.append(card)

    conn.commit()
    conn.close()
    return inserted


@router.get("/flashcards/{doc_id}")
async def get_flashcards(doc_id: int, topic: str = None):
    conn = get_connection()
    if topic:
        rows = conn.execute(
            "SELECT * FROM flashcards WHERE document_id=? AND topic=?", (doc_id, topic)
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM flashcards WHERE document_id=?", (doc_id,)
        ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.delete("/flashcards/{doc_id}")
async def clear_flashcards(doc_id: int):
    conn = get_connection()
    conn.execute("DELETE FROM flashcards WHERE document_id=?", (doc_id,))
    conn.commit()
    conn.close()
    return {"message": "Flashcards cleared"}
