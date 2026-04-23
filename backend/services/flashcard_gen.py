"""
flashcard_gen.py – LearnForge
Primary: Llama 3 via Ollama
Fallback: definition-pattern extraction + sentence Q-A pairs
"""
import re, json, random, logging
from typing import List, Dict, Optional
from collections import Counter

logger = logging.getLogger(__name__)

SYSTEM = (
    "You are an expert educator creating flashcards for studying. "
    "Each flashcard must have a clear concept on the front and a precise, "
    "self-contained explanation on the back. Base everything on the provided text."
)

STOP = {
    "the","a","an","is","are","was","were","be","been","have","has","this","that",
    "these","those","it","they","we","you","and","but","or","for","in","on","at",
    "to","of","by","with","from","not","also","such","which","when","where","how",
    "what","who","more","some","other","into","each","all","both","very","just",
}


def generate_flashcards(text: str, num: int = 20, topic: Optional[str] = None) -> List[Dict]:
    if topic:
        paras = [p for p in text.split("\n\n") if topic.lower() in p.lower()]
        text  = "\n\n".join(paras) if paras else text

    cards, seen = [], set()

    # 1. Llama 3 batch
    for c in _llama_cards(text, num):
        k = c["front"].lower().strip()
        if k not in seen:
            seen.add(k); cards.append(c)
        if len(cards) >= num:
            break

    # 2. Definition patterns
    for c in _def_cards(text):
        if len(cards) >= num:
            break
        k = c["front"].lower().strip()
        if k not in seen:
            seen.add(k); cards.append(c)

    # 3. Sentence pairs
    for c in _sentence_cards(text):
        if len(cards) >= num:
            break
        k = c["front"].lower().strip()
        if k not in seen:
            seen.add(k); cards.append(c)

    return cards[:num]


def _llama_cards(text: str, num: int) -> List[Dict]:
    try:
        from core.ollama_client import generate, is_available
        if not is_available():
            return []
        snippet = " ".join(text.split()[:4000])
        prompt = f"""Create {num} study flashcards from this text.
Each flashcard:
- Front: a specific concept, term, or question (not generic)
- Back: a clear, complete explanation or answer based on the text

Return ONLY a JSON array:
[{{"front":"What is X?","back":"X is...","category":"definition"}}]

Text:
{snippet}
JSON:"""
        raw  = generate(prompt, system=SYSTEM, temperature=0.35, max_tokens=num*150, expect_json=True)
        raw  = _strip_fences(raw)
        data = json.loads(raw)
        if not isinstance(data, list):
            data = data.get("flashcards", data.get("cards", []))

        out = []
        for item in data:
            f = str(item.get("front") or item.get("term") or item.get("question") or "").strip()
            b = str(item.get("back")  or item.get("definition") or item.get("answer") or "").strip()
            cat = str(item.get("category","concept")).strip()
            if f and b and len(f) > 3 and len(b) > 10:
                out.append({"front":f,"back":b,"category":cat,"topic":None})
        logger.info(f"Llama-3 flashcards: {len(out)}")
        return out
    except Exception as e:
        logger.warning(f"Llama-3 flashcards failed: {e}")
        return []


def _def_cards(text: str) -> List[Dict]:
    pats = [
        (r'([A-Z][A-Za-z\s\(\)]{2,40}?)\s+(?:is|are)\s+(?:a|an|the)?\s*([^.!?]{20,180})[.!?]', "definition"),
        (r'([A-Z][A-Za-z\s\(\)]{2,40}?)\s+(?:refers to|means|is defined as)\s+([^.!?]{15,150})[.!?]', "definition"),
        (r'([A-Z][A-Za-z\s\(\)]{2,30}?)\s+(?:enables|allows|provides|is used to)\s+([^.!?]{15,150})[.!?]', "concept"),
    ]
    out, seen = [], set()
    for pat, cat in pats:
        for m in re.finditer(pat, text):
            term, defn = m.group(1).strip(), m.group(2).strip()
            k = term.lower()
            if 3 < len(term) < 50 and len(defn) > 15 and k not in STOP and k not in seen:
                seen.add(k)
                out.append({"front": term, "back": defn, "category": cat, "topic": None})
    return out


def _sentence_cards(text: str) -> List[Dict]:
    out = []
    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 30]
    for sent in sents:
        caps = re.findall(r"\b([A-Z][a-z]{3,}(?:\s+[A-Z][a-z]{3,})?)\b", sent)
        if not caps:
            continue
        term = caps[0]
        if term.lower() in STOP or len(term) < 4:
            continue
        out.append({
            "front":    f"What does {term} mean in this context?",
            "back":     sent,
            "category": "recall",
            "topic":    None,
        })
        if len(out) >= 10:
            break
    return out


def _strip_fences(raw: str) -> str:
    raw = re.sub(r"^```(?:json)?\s*", "", raw.strip(), flags=re.MULTILINE)
    return re.sub(r"\s*```$", "", raw, flags=re.MULTILINE).strip()
