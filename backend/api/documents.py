from fastapi import APIRouter, HTTPException
import json, os
from db.database import get_connection

router = APIRouter()


@router.get("/documents")
async def list_documents():
    conn = get_connection()
    rows = conn.execute("SELECT * FROM documents ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.get("/documents/{doc_id}")
async def get_document(doc_id: int):
    conn = get_connection()
    row = conn.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Not found")
    return dict(row)


@router.delete("/documents/{doc_id}")
async def delete_document(doc_id: int):
    conn = get_connection()
    row = conn.execute("SELECT filename FROM documents WHERE id=?", (doc_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "Not found")
    conn.execute("DELETE FROM documents WHERE id=?", (doc_id,))
    conn.commit()
    conn.close()
    fpath = os.path.join("uploads", row["filename"])
    if os.path.exists(fpath):
        os.unlink(fpath)
    return {"message": "Deleted"}


@router.get("/pages/{doc_id}")
async def get_pages(doc_id: int):
    conn = get_connection()
    rows = conn.execute("SELECT * FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@router.get("/chunks/{doc_id}")
async def get_chunks(doc_id: int):
    conn = get_connection()
    rows = conn.execute("SELECT * FROM chunks WHERE document_id=? ORDER BY chunk_index", (doc_id,)).fetchall()
    conn.close()
    return [dict(r) for r in rows]
