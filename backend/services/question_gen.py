"""
question_gen.py – LearnForge
Primary  : Llama 3 via Ollama (JSON batch)
Fallback : Definition-pattern MCQ + concept questions
Rules    : NO fill-in-the-blank, NO repeated questions, real understanding tested
"""
import re, json, random, hashlib, logging
from typing import List, Dict, Optional
from collections import Counter

logger = logging.getLogger(__name__)

SYSTEM = (
    "You are an expert educator creating exam questions. "
    "Test genuine understanding — not word-matching or fill-in-the-blank. "
    "Base every question strictly on the provided text."
)
STOP = {
    "the","a","an","is","are","was","were","be","been","have","has","this","that",
    "these","those","it","they","we","you","and","but","or","for","in","on","at",
    "to","of","by","with","from","not","also","such","which","when","where","how",
    "what","who","more","some","other","into","each","all","both","very","just",
    "now","well","back","still","data","use","used","using","system","model",
    "method","type","design","process","development","software","technology",
}
DESC_CATS = [
    ("conceptual",   "Explain {topic} in detail, including its key characteristics and significance."),
    ("application",  "How is {topic} applied in practice? Provide a concrete real-world example."),
    ("analytical",   "Analyze the advantages and disadvantages of {topic}."),
    ("comparison",   "How does {topic} differ from alternative approaches mentioned in the text?"),
    ("evaluative",   "Critically evaluate {topic} — what are its strengths and limitations?"),
    ("cause-effect", "What problems does {topic} solve and what outcomes does it produce?"),
    ("procedural",   "Describe the steps or process involved in {topic}."),
    ("inferential",  "What conclusions can be drawn about {topic} from the document?"),
]


def _qhash(t: str) -> str:
    return hashlib.md5(re.sub(r"\s+", " ", t.lower().strip())[:120].encode()).hexdigest()[:10]


def _strip_fences(raw: str) -> str:
    raw = re.sub(r"^```(?:json)?\s*", "", raw.strip(), flags=re.MULTILINE)
    return re.sub(r"\s*```$", "", raw, flags=re.MULTILINE).strip()


# ══════════════════════════════════════════════════════════════════════
#  MCQ
# ══════════════════════════════════════════════════════════════════════
def generate_mcq(text: str, num: int = 10, difficulty: str = "medium") -> List[Dict]:
    questions, seen = [], set()

    for q in _llama_mcq(text, num, difficulty):
        h = _qhash(q["question_text"])
        if h not in seen:
            seen.add(h); questions.append(q)
        if len(questions) >= num: break

    for q in _def_mcq(text, difficulty):
        if len(questions) >= num: break
        h = _qhash(q["question_text"])
        if h not in seen:
            seen.add(h); questions.append(q)

    for q in _concept_mcq(text, difficulty):
        if len(questions) >= num: break
        h = _qhash(q["question_text"])
        if h not in seen:
            seen.add(h); questions.append(q)

    return questions[:num]


def _llama_mcq(text: str, num: int, difficulty: str) -> List[Dict]:
    try:
        from core.ollama_client import generate, is_available
        if not is_available(): return []

        snippet = " ".join(text.split()[:3500])
        prompt = f"""Generate exactly {num} multiple-choice exam questions from this text.

RULES (strictly follow):
- Questions must test UNDERSTANDING of concepts, not word recall
- NO fill-in-the-blank (no blanks like _____)
- NO "what word means X" questions
- Ask about: purposes, differences, advantages, processes, how things work
- 4 options per question
- One clearly correct answer based on the text

TEXT:
{snippet}

Return ONLY valid JSON array (no markdown):
[{{"question":"...","options":["A","B","C","D"],"correct":"A","explanation":"..."}}]"""

        raw  = generate(prompt, system=SYSTEM, temperature=0.4, max_tokens=num*180, expect_json=True)
        data = json.loads(_strip_fences(raw))
        if not isinstance(data, list):
            data = data.get("questions", data.get("mcqs", []))

        out = []
        for item in data:
            q    = (item.get("question") or "").strip()
            opts = [str(o).strip() for o in (item.get("options") or [])[:4]]
            ca   = (item.get("correct") or "").strip()
            expl = (item.get("explanation") or "").strip()

            if not q or len(q) < 20 or len(opts) < 2: continue
            if "fill in" in q.lower() or "_____" in q or "______" in q: continue

            while len(opts) < 4: opts.append("None of the above")
            opts = list(dict.fromkeys(opts))[:4]
            if ca not in opts: ca = opts[0]
            random.shuffle(opts)

            out.append({"question_type":"mcq","category":"conceptual",
                        "question_text":q,"options":opts,"correct_answer":ca,
                        "explanation":expl or q,"difficulty":difficulty})

        logger.info(f"Llama-3 MCQ: {len(out)} questions")
        return out

    except Exception as e:
        logger.warning(f"Llama-3 MCQ failed: {e}")
        return []


def _def_mcq(text: str, difficulty: str) -> List[Dict]:
    pats = [
        r'([A-Z][A-Za-z\s\(\)]{2,40}?)\s+(?:is|are)\s+(?:a|an|the)?\s*([^.!?]{20,150})[.!?]',
        r'([A-Z][A-Za-z\s\(\)]{2,40}?)\s+(?:refers to|means|is defined as)\s+([^.!?]{15,120})[.!?]',
        r'([A-Z][A-Za-z\s\(\)]{2,30}?)\s+(?:enables|allows|provides)\s+([^.!?]{15,120})[.!?]',
    ]
    defs = []
    for pat in pats:
        for m in re.finditer(pat, text):
            t, d = m.group(1).strip(), m.group(2).strip()
            if 3 < len(t) < 50 and len(d) > 15 and t.lower() not in STOP:
                defs.append((t, d))

    seen_t, unique = set(), []
    for t, d in defs:
        if t.lower() not in seen_t:
            seen_t.add(t.lower()); unique.append((t, d))
    random.shuffle(unique)

    all_d = [d for _, d in unique]
    out = []
    for term, cd in unique[:10]:
        distractors = [d for d in all_d if d != cd]
        random.shuffle(distractors)
        distractors = (distractors[:3] + ["A concept not described in this document"]*3)[:3]
        opts = [cd[:110]] + [d[:110] for d in distractors]
        random.shuffle(opts)
        ca = cd[:110]
        if ca not in opts: ca = opts[0]
        out.append({"question_type":"mcq","category":"definition",
                    "question_text":f"What is {term}?","options":opts,
                    "correct_answer":ca,"explanation":f"{term}: {cd}","difficulty":difficulty})
    return out


def _concept_mcq(text: str, difficulty: str) -> List[Dict]:
    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if 30 < len(s.strip()) < 200]
    priority = [s for s in sents if re.search(
        r'\b(primary|main|key|major|purpose|function|advantage|enables)\b', s, re.I)]
    candidates = (priority + sents)[:8]
    random.shuffle(candidates)
    out = []
    for sent in candidates[:5]:
        m = re.match(r'^([A-Z][^,\.]{3,40}?)\s+(?:is|are|means|enables|provides|allows)\s+(.{20,})', sent)
        if not m: continue
        subj = m.group(1).strip()
        pred = m.group(2).strip().rstrip(".")
        others = [s for s in sents if s != sent]
        distractors = [s[:80].rstrip(".,;") for s in others[:3]]
        while len(distractors) < 3:
            distractors.append(f"An alternative function not related to {subj}")
        opts = [pred[:100]] + [d[:100] for d in distractors]
        random.shuffle(opts)
        ca = pred[:100]
        if ca not in opts: ca = opts[0]
        out.append({"question_type":"mcq","category":"conceptual",
                    "question_text":f"What is the primary function or purpose of {subj}?",
                    "options":opts,"correct_answer":ca,"explanation":sent,"difficulty":difficulty})
    return out


# ══════════════════════════════════════════════════════════════════════
#  Descriptive
# ══════════════════════════════════════════════════════════════════════
def generate_descriptive(text: str, num: int = 5) -> List[Dict]:
    topics = _extract_topics(text, n=num*4) or \
             ["main concept","key principles","implementation","advantages","challenges"]

    llama_q = _llama_desc(text, topics, num)
    if len(llama_q) >= num: return llama_q[:num]

    questions, seen, used = [], set(), set()
    cats = list(DESC_CATS); random.shuffle(cats)
    for cat, tmpl in cats:
        if len(questions) >= num: break
        topic = next((t for t in topics if t.lower() not in used), topics[0])
        q_text = tmpl.format(topic=topic)
        h = _qhash(q_text)
        if h in seen: continue
        seen.add(h); used.add(topic.lower())
        hint = _find_sent(text, topic)
        questions.append({"question_type":"descriptive","category":cat,
                          "question_text":q_text,"options":None,
                          "correct_answer":hint,"explanation":hint,"difficulty":"medium"})

    merged, seen2, out = llama_q + questions, set(), []
    for q in merged:
        h = _qhash(q["question_text"])
        if h not in seen2: seen2.add(h); out.append(q)
        if len(out) >= num: break
    return out[:num]


def _llama_desc(text: str, topics: List[str], num: int) -> List[Dict]:
    try:
        from core.ollama_client import generate, is_available
        if not is_available(): return []
        snippet = " ".join(text.split()[:3000])
        cats = ", ".join(t[0] for t in DESC_CATS[:num])
        prompt = f"""Generate {num} diverse exam questions from this text.
Categories to use: {cats} — one per question.
Each question must be about a DIFFERENT specific topic from the text.
Return ONLY valid JSON:
[{{"question":"...","category":"conceptual","hint":"brief answer"}}]

Text:
{snippet}"""
        raw  = generate(prompt, system=SYSTEM, temperature=0.5, max_tokens=num*150, expect_json=True)
        data = json.loads(_strip_fences(raw))
        if not isinstance(data, list): data = data.get("questions", [])
        return [{"question_type":"descriptive","category":item.get("category","conceptual"),
                 "question_text":item.get("question","").strip(),"options":None,
                 "correct_answer":item.get("hint",""),"explanation":item.get("hint",""),
                 "difficulty":"medium"}
                for item in data if len((item.get("question") or "").strip()) > 15]
    except Exception as e:
        logger.warning(f"Llama-3 descriptive failed: {e}")
        return []


def generate_mixed(text: str, num_mcq: int = 8, num_desc: int = 4) -> List[Dict]:
    """Always returns both MCQ and descriptive questions — never just one type."""
    mcqs  = generate_mcq(text, num_mcq)
    descs = generate_descriptive(text, num_desc)

    # Guarantee MCQs exist
    if not mcqs:
        mcqs = _def_mcq(text, "medium")[:max(4, num_mcq//2)]
    if not mcqs:
        mcqs = _concept_mcq(text, "medium")[:3]

    # Guarantee descriptive exist
    if not descs:
        descs = _fallback_desc(text)[:max(3, num_desc)]

    # Still enforce minimum counts
    while len(mcqs) < min(3, num_mcq):
        mcqs.append({
            "question_type": "mcq", "category": "conceptual",
            "question_text": f"Based on the document, which statement is most accurate?",
            "options": ["The document discusses key concepts in detail",
                        "The document only covers introductory material",
                        "The document focuses on unrelated topics",
                        "The document does not provide any analysis"],
            "correct_answer": "The document discusses key concepts in detail",
            "explanation": "Based on the overall content of the document.",
            "difficulty": "easy",
        })
        break  # Only add one generic fallback

    while len(descs) < min(2, num_desc):
        descs.append({
            "question_type": "descriptive", "category": "conceptual",
            "question_text": "Summarise the main ideas presented in the document.",
            "options": None,
            "correct_answer": "Refer to the document content.",
            "explanation": "", "difficulty": "medium",
        })
        break

    return mcqs[:num_mcq] + descs[:num_desc]



def _fallback_desc(text: str) -> list:
    """
    Pure-regex descriptive questions — no LLM needed.
    Guarantees at least some descriptive questions for any document.
    """
    topics = _extract_topics(text, n=8) or ["the main concept", "key principles", "the process described"]
    cats = [
        ("conceptual",   "Explain {topic} as described in the document."),
        ("application",  "How is {topic} applied or used according to the text?"),
        ("analytical",   "What are the advantages and limitations of {topic} based on the document?"),
        ("cause-effect", "What problems does {topic} solve? What are its outcomes?"),
    ]
    out, seen = [], set()
    for i, topic in enumerate(topics[:4]):
        cat, tmpl = cats[i % len(cats)]
        q_text = tmpl.format(topic=topic)
        hint   = _find_sent(text, topic)
        k = q_text.lower()[:60]
        if k not in seen:
            seen.add(k)
            out.append({
                "question_type": "descriptive",
                "category":      cat,
                "question_text": q_text,
                "options":       None,
                "correct_answer": hint,
                "explanation":   hint,
                "difficulty":    "medium",
            })
    return out


# ── Helpers ───────────────────────────────────────────────────────────
def _extract_topics(text: str, n: int = 15) -> List[str]:
    caps = re.findall(r'\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){0,2})\b', text)
    kw   = re.findall(r'\b([a-z]{6,})\b', text.lower())
    all_t = caps + [w.title() for w in kw if w not in STOP]
    counts = Counter(all_t)
    seen, out = set(), []
    for t, _ in counts.most_common(n*3):
        tl = t.lower()
        if tl not in STOP and tl not in seen and len(t) > 3:
            seen.add(tl); out.append(t)
        if len(out) >= n: break
    random.shuffle(out)
    return out


def _find_sent(text: str, topic: str) -> str:
    for s in re.split(r"(?<=[.!?])\s+", text):
        if topic.lower() in s.lower() and len(s) > 20:
            return s.strip()[:300]
    sents = re.split(r"(?<=[.!?])\s+", text)
    return sents[0].strip()[:300] if sents else ""
