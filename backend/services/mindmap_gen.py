"""
mindmap_gen.py – LearnForge
Generates clean 3-level mindmap: root → branch → sub → leaf
Primary : Llama 3 via Ollama (JSON)
Fallback : heading detection + TF-IDF noun phrases
Deduplication: global used_nodes set prevents ANY node appearing twice
"""
import re, json, logging
from typing import Dict, Any, List, Set
from collections import Counter

logger = logging.getLogger(__name__)

SYSTEM = (
    "You are an expert at building hierarchical concept maps from academic text. "
    "Extract SPECIFIC topics from the text — never generic words like "
    "'phase', 'design', 'process', 'development', 'software', 'system', 'method'."
)

# Words that must NEVER appear as mindmap nodes
BANNED: Set[str] = {
    "phase","design","process","programming","development","software","technology",
    "computer","network","information","management","application","service","system",
    "method","approach","type","model","use","used","using","based","given","result",
    "figure","table","example","show","provide","include","allow","support","work",
    "make","take","give","need","part","way","thing","step","stage","level","area",
    "field","section","chapter","introduction","conclusion","summary","overview",
    "concept","feature","aspect","element","component","structure","function",
    "operation","value","data","point","case","form","item","set","group","number",
}


def generate_mindmap(text: str, doc_name: str = "Document") -> Dict[str, Any]:
    clean = _clean_text(text)
    root  = _get_root(clean, doc_name)

    # Try Llama 3 first
    result = _llama_mindmap(clean, root)
    if result and len(result.get("branches", [])) >= 2:
        return result

    # Stat fallback
    return _stat_mindmap(clean, root)


# ── Llama 3 mindmap ───────────────────────────────────────────────────
def _llama_mindmap(text: str, root: str) -> Dict:
    try:
        from core.ollama_client import generate, is_available
        if not is_available():
            return {}

        snippet = " ".join(text.split()[:3500])
        prompt = f"""Analyze this document and create a 3-level mindmap.

Document: {root}
Text:
{snippet}

Rules:
- 4-6 main branches (specific topics from the text)
- 2-4 sub-topics per branch (specific aspects)
- 2-3 key terms per sub-topic (specific names, acronyms, technical terms)
- NEVER use generic words: phase, design, process, development, software, system, method, type
- Every node must be specific to THIS document

Return ONLY valid JSON:
{{
  "root": "{root}",
  "branches": [
    {{
      "name": "Specific Topic Name",
      "children": [
        {{
          "name": "Specific Sub-topic",
          "children": ["Specific Term 1", "Specific Term 2"]
        }}
      ]
    }}
  ]
}}"""

        raw  = generate(prompt, system=SYSTEM, temperature=0.3,
                        max_tokens=1500, expect_json=True)
        raw  = _strip_fences(raw)
        data = json.loads(raw)

        if "branches" not in data or not isinstance(data["branches"], list):
            return {}

        # Clean and deduplicate
        used: Set[str] = set()
        used.add(root.lower())
        clean_branches = []

        for branch in data["branches"][:6]:
            bname = str(branch.get("name", "")).strip()
            if not bname or _is_banned(bname) or bname.lower() in used:
                continue
            used.add(bname.lower())

            children = []
            for sub in (branch.get("children") or [])[:4]:
                if isinstance(sub, str):
                    sname, leaves = sub.strip(), []
                else:
                    sname  = str(sub.get("name", "")).strip()
                    leaves = [str(l).strip() for l in (sub.get("children") or [])]

                if not sname or _is_banned(sname) or sname.lower() in used:
                    continue
                used.add(sname.lower())

                clean_leaves = []
                for leaf in leaves[:3]:
                    leaf = leaf.strip()
                    if leaf and not _is_banned(leaf) and leaf.lower() not in used and len(leaf) > 2:
                        used.add(leaf.lower())
                        clean_leaves.append(leaf)

                children.append({"name": sname, "children": clean_leaves})

            if children:
                clean_branches.append({"name": bname, "children": children})

        if not clean_branches:
            return {}

        return {
            "root": data.get("root", root),
            "branches": clean_branches,
            "relationships": _corel([b["name"] for b in clean_branches], text),
            "metadata": _meta(clean_branches),
        }

    except Exception as e:
        logger.warning(f"Llama-3 mindmap failed: {e}")
        return {}


# ── Statistical fallback ──────────────────────────────────────────────
def _stat_mindmap(text: str, root: str) -> Dict:
    used: Set[str] = set()
    used.add(root.lower())

    main_topics = _headings(text, used)
    if len(main_topics) < 3:
        main_topics += _freq_nouns(text, 6, used)
    main_topics = main_topics[:6]

    branches = []
    for topic in main_topics:
        passage   = _passage(text, topic, 400)
        subtopics = _freq_nouns(passage, 4, used | {topic.lower()})
        subtopics = subtopics[:4]

        children = []
        for sub in subtopics:
            sub_passage = _passage(passage, sub, 200) or passage
            leaves = _specific_terms(sub_passage, used | {topic.lower(), sub.lower()}, n=3)
            for l in leaves:
                used.add(l.lower())
            children.append({"name": sub, "children": leaves})
            used.add(sub.lower())

        used.add(topic.lower())
        branches.append({"name": topic, "children": children})

    return {
        "root": root,
        "branches": branches,
        "relationships": _corel([b["name"] for b in branches], text),
        "metadata": _meta(branches),
    }


# ── Root extraction ───────────────────────────────────────────────────
def _get_root(text: str, fallback: str) -> str:
    try:
        from core.ollama_client import generate, is_available
        if is_available():
            snippet = " ".join(text.split()[:250])
            r = generate(
                f"What is the main subject of this document in 2-4 words? Reply with ONLY those words:\n{snippet}",
                system=SYSTEM, temperature=0.2, max_tokens=12,
            )
            r = r.strip().split("\n")[0].strip()
            if 2 < len(r) < 50:
                return r
    except Exception:
        pass
    return re.sub(r"\.[^.]+$", "", fallback)[:50]


# ── Node extraction helpers ───────────────────────────────────────────
def _headings(text: str, used: Set[str]) -> List[str]:
    out = []
    for line in text.split("\n"):
        line = line.strip()
        for pat in [r"^#{1,3}\s+(.+)$", r"^\d+[\.\)]\s+([A-Z].{3,50})$"]:
            m = re.match(pat, line)
            if m:
                t = m.group(1).strip().rstrip(":")
                if 3 < len(t) < 60 and not _is_banned(t) and t.lower() not in used:
                    out.append(t); used.add(t.lower())
                break
    return out


def _freq_nouns(text: str, n: int, exclude: Set[str]) -> List[str]:
    # Prefer multi-word capitalized phrases, then single technical nouns
    caps = re.findall(r"\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})*)\b", text)
    kw   = re.findall(r"\b([a-zA-Z]{5,})\b", text)
    all_t = caps + [w.title() for w in kw if w.lower() not in BANNED]
    counts = Counter(all_t)
    seen, out = set(exclude), []
    for t, freq in counts.most_common(n * 5):
        tl = t.lower()
        if tl in seen or _is_banned(t) or len(t) < 4:
            continue
        if freq < 2 and len(out) > 1:  # require freq≥2 except for first 2
            continue
        seen.add(tl); out.append(t)
        if len(out) >= n: break
    return out


def _specific_terms(text: str, exclude: Set[str], n: int = 3) -> List[str]:
    """Prefer acronyms, proper nouns, technical named entities."""
    candidates = []
    # Acronyms first (TCP, HTTP, XP, ASD etc.)
    for m in re.finditer(r"\b([A-Z]{2,8})\b", text):
        w = m.group(1)
        if w.lower() not in exclude and not _is_banned(w):
            candidates.append(w)
    # Capitalized technical terms
    for m in re.finditer(r"\b([A-Z][a-z]{3,}(?:\s+[A-Z][a-z]{3,})?)\b", text):
        w = m.group(1)
        if w.lower() not in exclude and not _is_banned(w):
            candidates.append(w)
    counts = Counter(candidates)
    seen, out = set(exclude), []
    for t, _ in counts.most_common(n * 3):
        if t.lower() not in seen:
            seen.add(t.lower()); out.append(t)
        if len(out) >= n: break
    return out


def _passage(text: str, topic: str, max_w: int = 400) -> str:
    tl = topic.lower()
    paras = [p for p in text.split("\n\n") if tl in p.lower()]
    combined = " ".join(paras) if paras else text
    return " ".join(combined.split()[:max_w])


def _corel(topics: List[str], text: str) -> List[Dict]:
    out = []
    for i, a in enumerate(topics):
        for b in topics[i+1:]:
            if any(a.lower() in p.lower() and b.lower() in p.lower()
                   for p in text.split("\n\n")):
                out.append({"from": a, "to": b, "label": "related to"})
    return out[:8]


def _meta(branches: List[Dict]) -> Dict:
    return {
        "total_branches":    len(branches),
        "total_subbranches": sum(len(b["children"]) for b in branches),
        "total_leaves":      sum(len(c["children"]) for b in branches for c in b["children"]),
    }


def _is_banned(term: str) -> bool:
    return term.lower().strip() in BANNED or len(term.strip()) < 3


def _clean_text(text: str) -> str:
    return re.sub(r"\s{3,}", "\n\n",
                  re.sub(r"[^\x09\x0A\x0D\x20-\x7E]", " ", text)).strip()


def _strip_fences(raw: str) -> str:
    raw = re.sub(r"^```(?:json)?\s*", "", raw.strip(), flags=re.MULTILINE)
    return re.sub(r"\s*```$", "", raw, flags=re.MULTILINE).strip()
