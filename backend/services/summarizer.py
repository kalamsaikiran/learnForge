"""
summarizer.py – LearnForge

Strategy (fast-first):
  1. Extractive summary always runs first (instant, no ML needed)
  2. If Llama 3 is available → enhances with LLM
  3. If BART is loaded (already warm) → use BART
  4. Never block waiting for a cold model to load

Topic summary:
  TF-IDF sentence scoring (pure Python, no ML) → always instant
  → then LLM polish if available
"""
import re, math, logging
from typing import List, Dict, Tuple

logger = logging.getLogger(__name__)

_bart = None          # Only loaded if explicitly warmed up
_MAX_BART = 900

SYSTEM = (
    "You are an expert academic assistant. "
    "Produce clear, accurate summaries based strictly on the provided text."
)
LENGTH_WORDS = {"short": 80, "medium": 200, "detailed": 400}
BART_CFG = {
    "short":    {"max_length": 100, "min_length": 40},
    "medium":   {"max_length": 220, "min_length": 80},
    "detailed": {"max_length": 420, "min_length": 150},
}
STOP = {
    "the","a","an","is","are","was","were","be","been","have","has","had","do",
    "does","did","will","would","could","should","may","might","can","and","but",
    "or","for","in","on","at","to","of","by","with","from","this","that","these",
    "those","it","its","they","them","we","our","you","your","he","she","his",
    "her","not","no","also","such","which","when","where","how","what","who",
    "than","more","some","about","each","all","both","other","into","just","very",
    "well","back","still","now","even","here","there","so","yet","too",
}


def _bart_warm() -> bool:
    """Return True only if BART is already loaded — never trigger loading."""
    return _bart is not None


def _get_bart():
    global _bart
    if _bart is None:
        from transformers import pipeline
        logger.info("Loading BART…")
        _bart = pipeline("summarization", model="facebook/bart-large-cnn",
                         device=-1, truncation=True)
    return _bart


def warmup_bart():
    """Call this from model_loader background thread — never from request path."""
    _get_bart()
    logger.info("BART warmed up")


# ══════════════════════════════════════════════════════════════════════
#  EXTRACTIVE — always instant, zero dependencies
# ══════════════════════════════════════════════════════════════════════
def _extractive(text: str, length: str = "medium") -> str:
    """
    Position + length weighted extractive summary.
    Always instant. Used as both standalone result and LLM pre-filter.
    """
    n = {"short": 4, "medium": 8, "detailed": 15}.get(length, 8)
    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 25]
    if not sents:
        return text[:600]
    if len(sents) <= n:
        return _dedup(" ".join(sents))

    # Score: early position + ideal length (15-40 words) + term frequency
    words_all = _tok(text)
    freq: Dict[str, int] = {}
    for w in words_all:
        freq[w] = freq.get(w, 0) + 1

    scored = []
    for i, s in enumerate(sents):
        pos_score  = 1.0 / (i + 1) if i < 5 else 0.3 / (i + 1)
        wc         = len(s.split())
        len_score  = 1.0 if 15 <= wc <= 40 else 0.5
        tfreq      = sum(freq.get(w, 0) for w in _tok(s)) / max(len(_tok(s)), 1)
        scored.append((pos_score + len_score + tfreq * 0.3, i, s))

    scored.sort(key=lambda x: -x[0])
    top_idx = {x[1] for x in scored[:n]}
    ordered = [s for i, s in enumerate(sents) if i in top_idx]
    return _dedup(" ".join(ordered))


# ══════════════════════════════════════════════════════════════════════
#  Core summarize — extractive first, LLM enhance if warm
# ══════════════════════════════════════════════════════════════════════
def summarize_text(text: str, length: str = "medium") -> str:
    text = _dedup(text.strip())
    if not text or len(text.split()) < 20:
        return text or "No content."

    tgt = LENGTH_WORDS.get(length, 200)

    # Step 1: Always get extractive result first (instant fallback)
    extractive_result = _extractive(text, length)

    # Step 2: Try Groq API
    groq_prompt = f"Summarize the following text in approximately {tgt} words.\n\nTEXT:\n{text}\n\nSUMMARY:"
    groq_result = _call_groq(groq_prompt, system=SYSTEM, max_tokens=tgt + 150)
    if groq_result and len(groq_result.split()) > 10:
        return _clean(groq_result)

    # Step 3: Try Llama 3 if available (non-blocking check)
    try:
        from core.ollama_client import generate, chunk_text, map_reduce, is_available
        if is_available():
            chunks = chunk_text(text)
            if len(chunks) == 1:
                r = generate(
                    f"Summarize the following text in approximately {tgt} words.\n\n"
                    f"TEXT:\n{text}\n\nSUMMARY:",
                    system=SYSTEM, temperature=0.3, max_tokens=tgt + 150,
                )
                return _clean(r)
            else:
                r = map_reduce(
                    text,
                    map_prompt_fn=lambda c: f"Summarize in 3-5 sentences:\n\n{c}\n\nSummary:",
                    reduce_prompt_fn=lambda parts: (
                        f"Merge into one {length} summary (~{tgt} words), no repetition:\n\n"
                        + "\n---\n".join(parts) + "\n\nFINAL SUMMARY:"
                    ),
                    system=SYSTEM, temperature=0.3,
                )
                return _clean(r)
    except Exception as e:
        logger.debug(f"Llama-3 skipped: {e}")

    # Step 4: BART only if already warm (don't block loading it here)
    if _bart_warm():
        words = text.split()
        snippet = " ".join(words[:_MAX_BART])
        cfg = BART_CFG.get(length, BART_CFG["medium"])
        try:
            r = _get_bart()(snippet, **cfg, do_sample=False, truncation=True)
            return _dedup(r[0]["summary_text"])
        except Exception as e:
            logger.debug(f"BART skipped: {e}")

    return extractive_result


# ══════════════════════════════════════════════════════════════════════
#  Hierarchical — for chunked docs
# ══════════════════════════════════════════════════════════════════════
def hierarchical_summarize(chunk_texts: List[str], length: str = "medium") -> str:
    if not chunk_texts:
        return "No content."
    if len(chunk_texts) == 1:
        return summarize_text(chunk_texts[0], length)

    # Compress each chunk extractively (fast)
    parts = [_extractive(c, "short") for c in chunk_texts]
    combined = _dedup(" ".join(parts))
    return summarize_text(combined, length)


# ══════════════════════════════════════════════════════════════════════
#  Multi-doc summary — TRUE combined synthesis
# ══════════════════════════════════════════════════════════════════════
def multi_doc_summarize(docs: List[dict], length: str = "medium") -> dict:
    """
    Produces a single coherent summary that synthesises ALL documents together.
    Does NOT just concatenate per-doc summaries.
    Strategy:
      1. Extract key sentences from each doc (TF-IDF extractive)
      2. Find common/important themes across all docs
      3. Groq or Ollama: write one unified structured summary
      4. Extractive merge fallback
    """
    if not docs:
        return {"overall": "No documents provided.", "per_doc": []}

    tgt = LENGTH_WORDS.get(length, 200)

    # Step 1: Extract representative sentences from each doc
    per_doc = []
    doc_extracts = []
    for doc in docs:
        text = doc.get("text", "").strip()
        if not text:
            per_doc.append({"id": doc["id"], "name": doc["name"], "summary": "No content."})
            continue
        # Extractive digest — top sentences per doc
        extract = _extractive(text, "medium")
        per_doc.append({"id": doc["id"], "name": doc["name"], "summary": extract})
        doc_extracts.append(f'--- Document: {doc["name"]} ---\n{extract}')

    if not doc_extracts:
        return {"overall": "No content found in the selected documents.", "per_doc": per_doc}

    if len(doc_extracts) == 1:
        return {"overall": per_doc[0]["summary"], "per_doc": per_doc}

    # Step 2: Build combined context (cap at ~1500 words to avoid token overflow)
    raw_combined = "\n\n".join(doc_extracts)
    words = raw_combined.split()
    if len(words) > 1500:
        raw_combined = " ".join(words[:1500])

    combined_prompt = (
        f"You are helping a student study. The following are extracts from {len(docs)} documents "
        f"on the same subject.\n\n"
        f"Your task: Write ONE unified, well-structured {length} summary (~{tgt} words) that:\n"
        f"1. Identifies and explains the COMMON themes and concepts across all documents\n"
        f"2. Highlights any complementary information (what each doc adds)\n"
        f"3. Is written as a single continuous paragraph — NOT a list of separate per-doc summaries\n"
        f"4. Avoids repetition — merge overlapping content\n"
        f"5. Reads as a single coherent study note\n\n"
        f"Documents:\n{raw_combined}\n\n"
        f"Write the unified combined summary as a single paragraph now:"
    )
    combined_system = (
        "You are an expert academic summarizer. "
        "Write in clear, flowing paragraphs. "
        "Focus on synthesis and integration — not just listing what each document says separately."
    )

    # Step 3a: Groq (free, fast)
    groq_result = _call_groq(combined_prompt, system=combined_system, max_tokens=tgt + 300)
    if groq_result and len(groq_result.split()) > 30:
        return {"overall": _as_paragraph(groq_result), "per_doc": per_doc}

    # Step 3b: Local Ollama
    try:
        from core.ollama_client import generate, is_available
        if is_available():
            r = generate(combined_prompt, system=combined_system,
                         temperature=0.25, max_tokens=tgt + 300)
            cleaned = _as_paragraph(r)
            if len(cleaned.split()) > 30:
                return {"overall": cleaned, "per_doc": per_doc}
    except Exception as e:
        logger.debug(f"Ollama multi-doc failed: {e}")

    # Step 4: Extractive merge — find sentences common/important across docs
    all_sents = _split_sents(raw_combined)
    # Score by TF-IDF across all documents (sentences appearing in multiple doc contexts rank higher)
    if all_sents:
        idf    = _build_idf(all_sents)
        scored = [(sum(idf.get(w, 0) for w in _tok(s)) / max(len(_tok(s)), 1), s)
                  for s in all_sents]
        scored.sort(key=lambda x: -x[0])
        n = {"short": 6, "medium": 10, "detailed": 18}.get(length, 10)
        top_sents = [s for _, s in scored[:n]]
        # Restore original order
        top_set   = set(top_sents)
        ordered   = [s for s in all_sents if s in top_set and not s.startswith("--- Document:")]
        overall   = _as_paragraph(_dedup(" ".join(ordered)))
    else:
        overall = _as_paragraph(_dedup(" ".join(d["summary"] for d in per_doc)))

    return {"overall": overall, "per_doc": per_doc}


# ══════════════════════════════════════════════════════════════════════
#  GROQ helper — free LLaMA3 API, no local model needed
# ══════════════════════════════════════════════════════════════════════
def _call_groq(prompt: str, system: str = "", max_tokens: int = 600) -> str:
    """Call Groq free API (llama3-8b-8192 — free tier, fast).
    Returns empty string if key not set or call fails."""
    import os, urllib.request, json as _json
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        return ""
    try:
        messages = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})
        body = _json.dumps({
            "model": "llama3-8b-8192",
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": 0.15,
        }).encode()
        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/chat/completions",
            data=body,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = _json.loads(resp.read())
        return data["choices"][0]["message"]["content"].strip()
    except Exception as e:
        logger.debug(f"Groq call failed: {e}")
        return ""


# ══════════════════════════════════════════════════════════════════════
#  TOPIC SUMMARY — TF-IDF filter → Groq LLaMA3 → Ollama → extractive
# ══════════════════════════════════════════════════════════════════════
def topic_summarize(text: str, topic: str, length: str = "medium") -> str:
    """
    Topic-specific summary pipeline:
    1. Paragraph-level filter  — keep only paragraphs that mention the topic (fast, zero ML)
    2. TF-IDF sentence scoring — rank sentences by relevance to the topic query
    3. Groq LLaMA3 (free API)  — synthesise a focused, structured summary from those sentences
    4. Ollama / local Llama3   — fallback if Groq key not set
    5. Pure extractive          — last resort, always works
    """
    topic = topic.strip()
    if not topic:
        return summarize_text(text, length)

    tgt = LENGTH_WORDS.get(length, 200)
    tw  = [w.lower() for w in topic.split() if len(w) > 2]

    # ── Step 1: Paragraph filter — only paragraphs mentioning the topic ──
    paras = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    topic_paras = [p for p in paras if any(w in p.lower() for w in [topic.lower()] + tw)]
    # If nothing at paragraph level, broaden — use any paragraph with any topic word
    if not topic_paras:
        topic_paras = [p for p in paras if any(w in p.lower() for w in tw)]
    # Still nothing — document doesn't cover this topic
    if not topic_paras:
        coverage = ", ".join(extract_key_topics(text, n=6))
        return (
            f"No content found about '{topic}' in this document.\n\n"
            f"This document covers: {coverage}.\n\n"
            f"Try one of the topics listed above, or rephrase your search term."
        )

    filtered_text = "\n\n".join(topic_paras)

    # ── Step 2: TF-IDF sentence scoring within filtered paragraphs ─────
    sents = _split_sents(filtered_text)
    if not sents:
        sents = _split_sents(text)

    idf       = _build_idf(sents)
    topic_vec = _tfidf_vec(_tok(topic), idf)
    scored: List[Tuple[float, int, str]] = []
    for i, s in enumerate(sents):
        sim = _cosine(topic_vec, _tfidf_vec(_tok(s), idf))
        sl  = s.lower()
        if topic.lower() in sl:
            sim += 0.60
        for w in tw:
            if len(w) > 3 and w in sl:
                sim += 0.15
        scored.append((sim, i, s))

    scored.sort(key=lambda x: -x[0])
    n_sents = {"short": 8, "medium": 15, "detailed": 25}.get(length, 15)
    top = scored[:n_sents]
    top.sort(key=lambda x: x[1])   # restore reading order
    selected = _dedup(" ".join(s for _, _, s in top))

    # Limit context to avoid token overflow
    words = selected.split()
    if len(words) > 1200:
        selected = " ".join(words[:1200])

    llm_prompt = (
        f'You are summarizing a student document. Write a focused, well-structured summary '
        f'covering ONLY the topic: "{topic}"\n\n'
        f'RULES:\n'
        f'- Write ONLY about "{topic}". Do not include unrelated content.\n'
        f'- Use ONLY the text excerpts provided. No external knowledge.\n'
        f'- Target ~{tgt} words. Use clear paragraphs.\n'
        f'- If a sub-topic (definition, examples, advantages, process) appears, cover it.\n'
        f'- Start directly with the content — no preamble like "Here is a summary".\n\n'
        f'Relevant excerpts from the document:\n"""{selected}"""\n\n'
        f'Summary about "{topic}":'
    )
    llm_system = (
        "You are a precise academic summarizer for students. "
        "Stay strictly on the requested topic. Never drift to unrelated content."
    )

    # ── Step 3: Groq LLaMA3 ──────────────────────────────────────────
    groq_result = _call_groq(llm_prompt, system=llm_system, max_tokens=tgt + 200)
    if groq_result and len(groq_result.split()) > 20:
        return f"[Topic: {topic}]\n\n{_clean(groq_result)}"

    # ── Step 4: Local Ollama / Llama3 ─────────────────────────────────
    try:
        from core.ollama_client import generate, is_available
        if is_available():
            r = generate(llm_prompt, system=llm_system, temperature=0.15, max_tokens=tgt + 200)
            cleaned = _clean(r)
            if len(cleaned.split()) > 20:
                return f"[Topic: {topic}]\n\n{cleaned}"
    except Exception as e:
        logger.debug(f"Ollama topic skipped: {e}")

    # ── Step 5: Extractive fallback — always works ─────────────────────
    return f"[Topic: {topic}]\n\n{selected}"


# ══════════════════════════════════════════════════════════════════════
#  Key topic extraction
# ══════════════════════════════════════════════════════════════════════
def extract_key_topics(text: str, n: int = 12) -> List[str]:
    """Fast statistical topic extraction — no LLM needed."""
    try:
        from core.ollama_client import generate, is_available
        if is_available():
            snippet = " ".join(text.split()[:2500])
            r = generate(
                f"List {n} distinct key topics in this text. "
                f"Return ONLY a numbered list, one topic per line.\n\nTEXT:\n{snippet}\n\nTOPICS:",
                system=SYSTEM, temperature=0.2, max_tokens=300,
            )
            topics = _parse_list(r, n)
            if len(topics) >= 3:
                return topics[:n]
    except Exception:
        pass
    return _stat_topics(text, n)


def _stat_topics(text: str, n: int) -> List[str]:
    from collections import Counter
    p = re.findall(r'\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b', text)
    k = re.findall(r'\b([a-z]{5,})\b', text.lower())
    counts = Counter(p + [w for w in k if w not in STOP])
    seen, out = set(), []
    for t, _ in counts.most_common(n * 4):
        tl = t.lower()
        if tl not in STOP and tl not in seen and len(t) > 3:
            seen.add(tl); out.append(t)
        if len(out) >= n: break
    return out


# ── TF-IDF helpers ────────────────────────────────────────────────────
def _build_idf(sents: List[str]) -> Dict[str, float]:
    N, df = len(sents), {}
    for s in sents:
        for w in set(_tok(s)):
            df[w] = df.get(w, 0) + 1
    return {w: math.log((N + 1) / (f + 1)) + 1 for w, f in df.items()}


def _tfidf_vec(words: List[str], idf: Dict[str, float]) -> Dict[str, float]:
    tf: Dict[str, int] = {}
    for w in words: tf[w] = tf.get(w, 0) + 1
    total = max(len(words), 1)
    return {w: (c / total) * idf.get(w, 1.0) for w, c in tf.items()}


def _cosine(a: Dict[str, float], b: Dict[str, float]) -> float:
    if not a or not b: return 0.0
    common = set(a) & set(b)
    if not common: return 0.0
    dot = sum(a[w] * b[w] for w in common)
    na  = math.sqrt(sum(v * v for v in a.values()))
    nb  = math.sqrt(sum(v * v for v in b.values()))
    return dot / (na * nb) if na * nb > 0 else 0.0


# ── Text helpers ──────────────────────────────────────────────────────
def _dedup(text: str) -> str:
    sents = re.split(r"(?<=[.!?])\s+", text.strip())
    seen, out = set(), []
    for s in sents:
        k = re.sub(r"\s+", " ", s.lower().strip())[:130]
        if k and k not in seen and len(k) > 10:
            seen.add(k); out.append(s)
    return " ".join(out)


def _split_sents(text: str) -> List[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 20]


def _tok(text: str) -> List[str]:
    return [w.lower() for w in re.findall(r"\b[a-zA-Z]{3,}\b", text) if w.lower() not in STOP]


def _clean(text: str) -> str:
    skip = re.compile(r"^(sure|here|okay|of course|below|summary|result|answer)[^a-z]", re.I)
    lines = [l for l in text.strip().split("\n") if not skip.match(l.strip())]
    return "\n".join(lines).strip()


def _as_paragraph(text: str) -> str:
    """Normalize output into paragraph prose (no bullets/numbered list formatting)."""
    cleaned = _clean(text)
    if not cleaned:
        return cleaned
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    normalized = [re.sub(r"^\s*(?:[-*•]|\d+[\.\)])\s*", "", ln) for ln in lines]
    return re.sub(r"\s+", " ", " ".join(normalized)).strip()


def _parse_list(raw: str, n: int) -> List[str]:
    out = []
    for line in raw.split("\n"):
        line = re.sub(r"^\s*\d+[\.\)]\s*", "", line).strip()
        line = re.sub(r"^\*+\s*", "", line).strip()
        if line and 3 < len(line) < 80:
            out.append(line)
        if len(out) >= n: break
    return out


def _quick_summarize(text: str) -> str:
    return _extractive(text, "short")
