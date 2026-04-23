"""
concept_linker.py
Extracts named concepts (entities, acronyms, defined terms) and
computes semantic similarity using sentence-transformers.
Improved: better filtering, type classification, richer relationship labels.
"""
import re
import json
import logging
from typing import List, Dict, Any, Optional
from collections import Counter
import numpy as np

logger = logging.getLogger(__name__)

_embed_model = None


def get_embed_model():
    global _embed_model
    if _embed_model is None:
        from sentence_transformers import SentenceTransformer
        logger.info("Loading sentence-transformers/all-MiniLM-L6-v2…")
        _embed_model = SentenceTransformer("all-MiniLM-L6-v2")
    return _embed_model


# ── Stop concepts — skip these even if they appear frequently ────────
_STOP_CONCEPTS = {
    "this","that","these","those","which","when","where","while","then","than",
    "some","many","each","both","such","very","just","also","well","back",
    "introduction","conclusion","summary","overview","chapter","section",
    "figure","table","page","note","example","definition","reference",
    "system","method","approach","technique","model","type","design",
    "process","phase","stage","step","level","part","aspect","factor",
    "result","output","input","value","data","number","case","point",
    "time","year","way","make","take","give","show","use","work",
}


# ── Concept type classification ──────────────────────────────────────
def classify_concept(term: str, context: str) -> str:
    ctx = context.lower()
    t   = term.lower()
    if re.fullmatch(r'[A-Z]{2,6}', term):
        return "acronym"
    if re.search(r'\b(algorithm|method|technique|procedure|heuristic)\b', ctx):
        return "method"
    if re.search(r'\b(theorem|law|principle|rule|axiom|postulate)\b', ctx):
        return "principle"
    if re.search(r'\b(model|framework|architecture|neural|network|classifier)\b', ctx):
        return "model"
    if re.search(r'\b(protocol|standard|specification|format|language)\b', ctx):
        return "standard"
    if re.search(r'\b(tool|library|software|platform|system|api|sdk)\b', ctx):
        return "tool"
    if re.search(r'\b(dataset|corpus|benchmark|database|repository)\b', ctx):
        return "dataset"
    if re.search(r'\b(is defined as|refers to|means|denotes|is called)\b', ctx):
        return "definition"
    return "concept"


# ── Main extraction function ─────────────────────────────────────────
def extract_concepts(text: str, max_concepts: int = 40) -> List[Dict]:
    """
    Extract named concepts from text.
    Returns deduplicated list sorted by frequency descending.
    """
    merged: Dict[str, Dict] = {}

    # Split by page markers for page attribution
    segments = re.split(r'\[(?:Page|Segment)\s+(\d+)\]', text)
    page_num = 1

    for part in segments:
        if re.fullmatch(r'\d+', part.strip()):
            page_num = int(part.strip())
            continue
        for c in _extract_from_segment(part, page_num):
            key = c["concept"].lower()
            if key in merged:
                merged[key]["page_numbers"] = list(
                    set(merged[key]["page_numbers"] + c["page_numbers"])
                )
                merged[key]["frequency"] += 1
            else:
                c["frequency"] = 1
                merged[key] = c

    # Filter: remove stop concepts and very short/long ones
    filtered = [
        c for c in merged.values()
        if c["concept"].lower() not in _STOP_CONCEPTS
        and 2 < len(c["concept"]) < 60
        and not c["concept"].isdigit()
    ]

    # Sort by frequency desc
    filtered.sort(key=lambda x: -x.get("frequency", 1))
    return filtered[:max_concepts]


def _extract_from_segment(text: str, page: int) -> List[Dict]:
    concepts = []

    # 1. Definition patterns: "X is/are defined as Y", "X refers to Y"
    for m in re.finditer(
        r'\b([A-Z][A-Za-z\s]{2,40}?)\s+(?:is|are|refers to|means|denotes|is called|is known as)\b',
        text
    ):
        term = m.group(1).strip().rstrip()
        if _valid_concept(term):
            ctx = text[max(0, m.start()-40): min(len(text), m.end()+120)]
            concepts.append(_make(term, ctx, page))

    # 2. Acronyms with expansions: "Transmission Control Protocol (TCP)"
    for m in re.finditer(
        r'([A-Z][a-zA-Z\s]{3,40}?)\s*\(([A-Z]{2,8})\)',
        text
    ):
        full, abbr = m.group(1).strip(), m.group(2).strip()
        ctx = text[max(0, m.start()-20): min(len(text), m.end()+80)]
        if _valid_concept(full):
            concepts.append(_make(full, ctx, page, "definition"))
        if _valid_concept(abbr):
            concepts.append(_make(abbr, ctx, page, "acronym"))

    # 3. Standalone acronyms: TCP, HTTP, API, XP, ASD
    for m in re.finditer(r'\b([A-Z]{2,8})\b', text):
        abbr = m.group(1)
        if abbr not in _STOP_CONCEPTS and len(abbr) >= 2:
            ctx = text[max(0, m.start()-50): min(len(text), m.end()+80)]
            concepts.append(_make(abbr, ctx, page, "acronym"))

    # 4. Capitalized multi-word noun phrases (proper/technical nouns)
    for m in re.finditer(
        r'\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){1,3})\b',
        text
    ):
        term = m.group(1).strip()
        if _valid_concept(term) and term.lower() not in _STOP_CONCEPTS:
            ctx = text[max(0, m.start()-40): min(len(text), m.end()+80)]
            concepts.append(_make(term, ctx, page))

    # 5. Single capitalized technical terms (only if freq > 1, handled by merge)
    for m in re.finditer(r'\b([A-Z][a-z]{4,20})\b', text):
        term = m.group(1)
        if term.lower() not in _STOP_CONCEPTS and _valid_concept(term):
            ctx = text[max(0, m.start()-30): min(len(text), m.end()+60)]
            concepts.append(_make(term, ctx, page))

    return concepts


def _make(term: str, context: str, page: int, ctype: str = None) -> Dict:
    return {
        "concept": term,
        "concept_type": ctype or classify_concept(term, context),
        "context": context.strip()[:200],
        "page_numbers": [page],
    }


def _valid_concept(term: str) -> bool:
    """Return True if term is worth keeping."""
    if len(term) < 3 or len(term) > 60:
        return False
    if term.lower() in _STOP_CONCEPTS:
        return False
    if re.fullmatch(r'[\d\s\W]+', term):
        return False
    return True


# ── Embeddings & links ───────────────────────────────────────────────
def compute_embeddings(texts: List[str]) -> np.ndarray:
    model = get_embed_model()
    return model.encode(texts, batch_size=32, show_progress_bar=False)


def compute_concept_links(
    concepts: List[Dict],
    threshold: float = 0.65,
) -> List[Dict]:
    if len(concepts) < 2:
        return []

    names = [c["concept"] for c in concepts]
    try:
        embs  = compute_embeddings(names)
        norms = np.linalg.norm(embs, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1e-9, norms)
        normed = embs / norms
        sim    = np.dot(normed, normed.T)
    except Exception as e:
        logger.error(f"Embeddings failed: {e}")
        return _keyword_links(concepts, threshold)

    links = []
    n = len(concepts)
    for i in range(n):
        for j in range(i + 1, n):
            s = float(sim[i, j])
            if s >= threshold:
                # Skip near-identical pairs (same token, different case)
                if names[i].lower() == names[j].lower():
                    continue
                links.append({
                    "concept_a_idx": i,
                    "concept_b_idx": j,
                    "concept_a": names[i],
                    "concept_b": names[j],
                    "similarity": round(s, 4),
                    "relationship": _rel_label(s, concepts[i], concepts[j]),
                    "type_a": concepts[i].get("concept_type", "concept"),
                    "type_b": concepts[j].get("concept_type", "concept"),
                })

    links.sort(key=lambda x: -x["similarity"])
    return links[:80]


def _rel_label(sim: float, ca: Dict, cb: Dict) -> str:
    """Generate a meaningful relationship label."""
    ta, tb = ca.get("concept_type","concept"), cb.get("concept_type","concept")

    if sim > 0.95: return "same concept"
    if sim > 0.90: return "closely related"

    # Type-specific labels
    if ta == "acronym" and tb == "definition": return "abbreviation of"
    if ta == "definition" and tb == "acronym": return "abbreviated as"
    if ta == "method" and tb == "model":        return "applied in"
    if ta == "model" and tb == "method":        return "uses"
    if ta == "principle" and tb == "method":    return "underlies"
    if ta == "method" and tb == "principle":    return "based on"
    if ta == "tool" and tb in ("method","model"): return "implements"
    if "definition" in (ta, tb):                return "defined alongside"

    if sim > 0.85: return "strongly related"
    if sim > 0.78: return "related"
    if sim > 0.70: return "associated with"
    return "weakly associated"


def _keyword_links(concepts: List[Dict], threshold: float) -> List[Dict]:
    """Fallback when embeddings unavailable."""
    stop = {"the","a","an","is","are","of","in","on","at","to"}
    links = []
    for i, ca in enumerate(concepts):
        wa = set(ca["concept"].lower().split()) - stop
        for j, cb in enumerate(concepts[i+1:], i+1):
            wb = set(cb["concept"].lower().split()) - stop
            if not wa or not wb:
                continue
            overlap = len(wa & wb) / len(wa | wb)
            if overlap >= threshold * 0.6:
                links.append({
                    "concept_a_idx": i, "concept_b_idx": j,
                    "concept_a": ca["concept"], "concept_b": cb["concept"],
                    "similarity": round(overlap, 4),
                    "relationship": "keyword overlap",
                    "type_a": ca.get("concept_type","concept"),
                    "type_b": cb.get("concept_type","concept"),
                })
    links.sort(key=lambda x: -x["similarity"])
    return links[:80]


# ── Graph builder ────────────────────────────────────────────────────
def build_graph(concepts: List[Dict], links: List[Dict]) -> Dict:
    TYPE_COLORS = {
        "concept":    {"fill":"#EEEDFE","stroke":"#7F77DD","text":"#3C3489"},
        "method":     {"fill":"#E1F5EE","stroke":"#1D9E75","text":"#085041"},
        "principle":  {"fill":"#FAEEDA","stroke":"#EF9F27","text":"#633806"},
        "model":      {"fill":"#E6F1FB","stroke":"#378ADD","text":"#042C53"},
        "definition": {"fill":"#EAF3DE","stroke":"#639922","text":"#173404"},
        "dataset":    {"fill":"#FCEBEB","stroke":"#E24B4A","text":"#791F1F"},
        "tool":       {"fill":"#F1EFE8","stroke":"#888780","text":"#2C2C2A"},
        "acronym":    {"fill":"#FBEAF0","stroke":"#D4537E","text":"#4B1528"},
        "standard":   {"fill":"#E6F1FB","stroke":"#185FA5","text":"#042C53"},
    }
    nodes = []
    for i, c in enumerate(concepts):
        ctype = c.get("concept_type", "concept")
        color = TYPE_COLORS.get(ctype, TYPE_COLORS["concept"])
        nodes.append({
            "id": i,
            "label": c["concept"],
            "type": ctype,
            "frequency": c.get("frequency", 1),
            "page_numbers": c.get("page_numbers", []),
            "document_id": c.get("document_id"),
            **color,
        })

    edges = [
        {
            "source": lnk["concept_a_idx"],
            "target": lnk["concept_b_idx"],
            "weight": lnk["similarity"],
            "label":  lnk["relationship"],
        }
        for lnk in links
    ]
    return {"nodes": nodes, "edges": edges}
