from typing import List, Dict, Any
import re


class AdaptiveChunker:
    TARGET_WORDS = 1200
    MIN_WORDS = 400
    MAX_WORDS = 2500

    @classmethod
    def chunk(cls, pages: List[Dict]) -> List[Dict]:
        if not pages:
            return []

        total_words = sum(p.get("word_count", 0) for p in pages)
        total_pages = len(pages)
        ppc = cls._calc_ppc(total_pages, total_words)

        chunks, idx = [], 0
        while idx < total_pages:
            window = pages[idx:idx + ppc]
            wc = sum(p.get("word_count", 0) for p in window)

            # Extend if too small and not at end
            while wc < cls.MIN_WORDS and idx + len(window) < total_pages:
                window.append(pages[idx + len(window)])
                wc = sum(p.get("word_count", 0) for p in window)

            chunks.append({
                "chunk_index": len(chunks),
                "start_page": window[0]["page_number"],
                "end_page": window[-1]["page_number"],
                "content": cls._merge(window),
                "token_count": wc,
            })
            idx += len(window)

        return chunks

    @classmethod
    def _calc_ppc(cls, total_pages: int, total_words: int) -> int:
        avg = total_words / max(total_pages, 1)
        if avg == 0:
            return max(3, total_pages // 8)
        ideal = cls.TARGET_WORDS / avg
        ppc = max(1, min(25, round(ideal)))
        if total_pages > 100:
            ppc = max(ppc, total_pages // 12)
        elif total_pages > 50:
            ppc = max(ppc, total_pages // 8)
        return ppc

    @classmethod
    def _merge(cls, pages: List[Dict]) -> str:
        return "\n\n".join(
            f"[Page {p['page_number']}]\n{p['content']}" for p in pages
        )


def deduplicate_text(text: str) -> str:
    """Remove repeated sentences from text."""
    sentences = re.split(r'(?<=[.!?])\s+', text)
    seen, unique = set(), []
    for s in sentences:
        key = re.sub(r'\s+', ' ', s.lower().strip())
        if key not in seen and len(key) > 10:
            seen.add(key)
            unique.append(s)
    return " ".join(unique)


def merge_multi_doc_text(docs_pages: List[List[Dict]]) -> str:
    """
    Intelligently merge content from multiple documents.
    Adds doc separators for context.
    """
    parts = []
    for doc_idx, pages in enumerate(docs_pages):
        doc_text = "\n\n".join(p["content"] for p in pages)
        parts.append(f"=== Document {doc_idx + 1} ===\n{doc_text}")
    return "\n\n".join(parts)
