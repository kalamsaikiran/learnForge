"""
text_utils.py
Shared text cleaning and deduplication utilities used across services.
"""
import re
from typing import List


def clean(text: str) -> str:
    """Remove control chars, normalize whitespace, strip."""
    if not text:
        return ""
    text = re.sub(r'[^\x09\x0A\x0D\x20-\x7E\u00A0-\uFFFF]', '', text)
    text = re.sub(r'\n{3,}', '\n\n', text)
    text = re.sub(r'[ \t]{2,}', ' ', text)
    return text.strip()


def dedup_sentences(text: str, min_len: int = 12) -> str:
    """Remove duplicate sentences from a block of text."""
    sents = re.split(r'(?<=[.!?])\s+', text.strip())
    seen, out = set(), []
    for s in sents:
        key = re.sub(r'\s+', ' ', s.lower().strip())[:140]
        if key and key not in seen and len(key) >= min_len:
            seen.add(key)
            out.append(s)
    return " ".join(out)


def dedup_list(items: List[str], case_insensitive: bool = True) -> List[str]:
    """Remove duplicates from a list while preserving order."""
    seen, result = set(), []
    for item in items:
        key = item.lower().strip() if case_insensitive else item.strip()
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def truncate_words(text: str, max_words: int) -> str:
    words = text.split()
    return " ".join(words[:max_words]) if len(words) > max_words else text


def split_sentences(text: str) -> List[str]:
    return [s.strip() for s in re.split(r'(?<=[.!?])\s+', text) if s.strip()]


def split_paragraphs(text: str, min_words: int = 30) -> List[str]:
    paras = [p.strip() for p in re.split(r'\n{2,}', text) if p.strip()]
    result = [p for p in paras if len(p.split()) >= min_words]
    if not result:
        # Fallback: sentence-group chunks
        sents = split_sentences(text)
        buf, wc = [], 0
        for s in sents:
            buf.append(s)
            wc += len(s.split())
            if wc >= min_words:
                result.append(" ".join(buf))
                buf, wc = [], 0
        if buf:
            result.append(" ".join(buf))
    return result


def extract_capitalized_phrases(text: str, max_words: int = 3) -> List[str]:
    pattern = r'\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,' + str(max_words - 1) + r'})\b'
    return re.findall(pattern, text)


def word_count(text: str) -> int:
    return len(text.split()) if text else 0


def reading_time_minutes(text: str, wpm: int = 200) -> float:
    return round(word_count(text) / wpm, 1)
