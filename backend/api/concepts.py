from fastapi import APIRouter, HTTPException
from db.database import get_connection
from services.concept_linker import (
    extract_concepts, compute_concept_links, build_graph
)
from models.schemas import ConceptLinkRequest
import json

router = APIRouter()


def _get_text(conn, doc_id: int) -> str:
    rows = conn.execute(
        "SELECT content FROM pages WHERE document_id=? ORDER BY page_number", (doc_id,)
    ).fetchall()
    return " ".join(r["content"] for r in rows)


@router.post("/concept-links")
async def create_concept_links(req: ConceptLinkRequest):
    conn = get_connection()

    # Resolve doc IDs
    if req.session_id and not req.document_ids:
        rows = conn.execute(
            "SELECT id FROM documents WHERE session_id=? AND status='done'",
            (req.session_id,)
        ).fetchall()
        doc_ids = [r["id"] for r in rows]
    elif req.document_ids:
        doc_ids = req.document_ids
    else:
        rows = conn.execute("SELECT id FROM documents WHERE status='done'").fetchall()
        doc_ids = [r["id"] for r in rows]

    if not doc_ids:
        conn.close()
        raise HTTPException(404, "No processed documents found")

    all_concepts = []
    for did in doc_ids:
        existing = conn.execute(
            "SELECT * FROM concepts WHERE document_id=?", (did,)
        ).fetchall()
        if existing:
            for c in existing:
                all_concepts.append({
                    "id": c["id"],
                    "concept": c["concept"],
                    "concept_type": c["concept_type"] or "concept",
                    "document_id": did,
                    "page_numbers": json.loads(c["page_numbers"]) if c["page_numbers"] else [],
                    "frequency": c["frequency"] or 1,
                })
        else:
            text = _get_text(conn, did)
            concepts = extract_concepts(text[:6000])
            ids = []
            for c in concepts:
                cur = conn.execute(
                    "INSERT INTO concepts (document_id, session_id, concept, concept_type, page_numbers, frequency) VALUES (?,?,?,?,?,?)",
                    (did, req.session_id, c["concept"], c.get("concept_type","concept"),
                     json.dumps(c.get("page_numbers",[])), c.get("frequency",1))
                )
                c["id"] = cur.lastrowid
                c["document_id"] = did
                ids.append(c)
                all_concepts.append(c)
            conn.commit()

    if len(all_concepts) < 2:
        conn.close()
        return {"nodes": [], "edges": [], "total_concepts": 0, "total_links": 0}

    threshold = req.threshold or 0.65
    links = compute_concept_links(all_concepts, threshold)
    graph = build_graph(all_concepts, links)

    conn.close()
    return {
        "nodes": graph["nodes"],
        "edges": graph["edges"],
        "links": links[:60],
        "total_concepts": len(all_concepts),
        "total_links": len(links),
    }


@router.get("/concept-links/{doc_id}")
async def get_concept_links(doc_id: int):
    conn = get_connection()
    concepts = conn.execute(
        "SELECT * FROM concepts WHERE document_id=?", (doc_id,)
    ).fetchall()
    cids = [c["id"] for c in concepts]
    links = []
    if cids:
        ph = ",".join("?" for _ in cids)
        links = conn.execute(f"""
            SELECT cl.*, ca.concept as concept_a, cb.concept as concept_b,
                   ca.concept_type as type_a, cb.concept_type as type_b
            FROM concept_links cl
            JOIN concepts ca ON cl.concept_a_id = ca.id
            JOIN concepts cb ON cl.concept_b_id = cb.id
            WHERE cl.concept_a_id IN ({ph}) OR cl.concept_b_id IN ({ph})
            ORDER BY cl.similarity DESC LIMIT 60
        """, cids + cids).fetchall()
    conn.close()
    return {
        "concepts": [dict(c) for c in concepts],
        "links": [dict(l) for l in links],
    }
