"""
tests/test_smoke.py
Smoke tests for LearnForge backend services.
Run: python -m pytest tests/ -v
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import pytest


# ── Text utils ──────────────────────────────────────────────────────
def test_dedup_sentences():
    from core.text_utils import dedup_sentences
    text = "Machine learning is great. Machine learning is great. Deep learning matters."
    result = dedup_sentences(text)
    assert "Machine learning is great." in result
    assert result.count("Machine learning is great.") == 1


def test_clean():
    from core.text_utils import clean
    text = "Hello\x00World\n\n\n   multiple   spaces"
    result = clean(text)
    assert "\x00" not in result
    assert "   " not in result


def test_truncate_words():
    from core.text_utils import truncate_words
    text = " ".join(["word"] * 200)
    assert len(truncate_words(text, 50).split()) == 50


# ── Chunker ─────────────────────────────────────────────────────────
def test_adaptive_chunker_basic():
    from core.chunker import AdaptiveChunker
    pages = [
        {"page_number": i+1, "content": f"Content of page {i+1} " * 40, "word_count": 40}
        for i in range(20)
    ]
    chunks = AdaptiveChunker.chunk(pages)
    assert len(chunks) >= 1
    for c in chunks:
        assert "chunk_index" in c
        assert "content" in c
        assert c["start_page"] <= c["end_page"]


def test_adaptive_chunker_single_page():
    from core.chunker import AdaptiveChunker
    pages = [{"page_number": 1, "content": "Hello world " * 10, "word_count": 20}]
    chunks = AdaptiveChunker.chunk(pages)
    assert len(chunks) == 1


# ── Summarizer ──────────────────────────────────────────────────────
def test_extractive_fallback():
    """Test fallback summarizer (no model needed)."""
    from services.summarizer import _extractive_fallback
    text = "Neural networks learn from data. They use backpropagation. " * 10
    result = _extractive_fallback(text, "medium")
    assert len(result) > 20


def test_dedup_sentences_in_summarizer():
    from services.summarizer import _dedup_sentences
    text = "AI is powerful. AI is powerful. Machine learning helps AI."
    result = _dedup_sentences(text)
    assert result.count("AI is powerful") == 1


def test_extract_key_topics():
    from services.summarizer import extract_key_topics
    text = """
    Machine Learning is a subfield of Artificial Intelligence.
    Deep Learning uses Neural Networks with many layers.
    Gradient Descent optimizes Neural Networks during training.
    """
    topics = extract_key_topics(text, n=5)
    assert len(topics) > 0
    assert all(isinstance(t, str) for t in topics)


# ── Question gen ────────────────────────────────────────────────────
def test_keyword_mcq_fallback():
    from services.question_gen import _keyword_mcq
    para = "Backpropagation is an algorithm used to train Neural Networks efficiently."
    result = _keyword_mcq(para, "medium")
    if result:
        assert "question_text" in result
        assert "options" in result
        assert isinstance(result["options"], list)
        assert len(result["options"]) >= 2


def test_extract_topics_for_questions():
    from services.question_gen import _extract_topics
    text = "Transformers use Attention mechanisms. BERT is a Transformer model. GPT uses auto-regression."
    topics = _extract_topics(text, n=4)
    assert len(topics) > 0


# ── Flashcard gen ───────────────────────────────────────────────────
def test_definition_cards():
    from services.flashcard_gen import _definition_cards
    text = "Gradient Descent is an optimization algorithm used in machine learning."
    cards = _definition_cards(text)
    assert isinstance(cards, list)


def test_sentence_cards():
    from services.flashcard_gen import _sentence_cards
    para = "Backpropagation computes gradients efficiently using the Chain Rule."
    cards = _sentence_cards(para)
    assert isinstance(cards, list)


# ── Mindmap gen ─────────────────────────────────────────────────────
def test_freq_nouns():
    from services.mindmap_gen import _freq_nouns
    text = "Neural Networks use Backpropagation and Gradient Descent to learn representations."
    nouns = _freq_nouns(text, 5)
    assert len(nouns) > 0


def test_infer_relationships():
    from services.mindmap_gen import _infer_relationships
    text = "Machine Learning and Deep Learning overlap significantly. Machine Learning uses Statistics."
    rels = _infer_relationships(["Machine Learning", "Deep Learning"], text)
    assert isinstance(rels, list)


# ── Concept linker ──────────────────────────────────────────────────
def test_extract_concepts():
    from services.concept_linker import extract_concepts
    text = """
    [Page 1]
    Gradient Descent is an optimization method.
    Neural Networks are trained using Backpropagation.
    BERT is a Transformer model developed by Google.
    """
    concepts = extract_concepts(text, max_concepts=15)
    assert len(concepts) > 0
    for c in concepts:
        assert "concept" in c
        assert "concept_type" in c
        assert "page_numbers" in c


def test_keyword_links_fallback():
    from services.concept_linker import _keyword_links
    concepts = [
        {"concept": "Neural Network", "concept_type": "model", "page_numbers": [1], "frequency": 2},
        {"concept": "Neural Learning", "concept_type": "concept", "page_numbers": [1], "frequency": 1},
        {"concept": "Gradient Descent", "concept_type": "method", "page_numbers": [2], "frequency": 3},
    ]
    links = _keyword_links(concepts, threshold=0.3)
    assert isinstance(links, list)


def test_classify_concept():
    from services.concept_linker import classify_concept
    assert classify_concept("BERT", "BERT is a language model architecture") == "model"
    assert classify_concept("SGD", "SGD is an optimization algorithm") == "method"


# ── Cache ───────────────────────────────────────────────────────────
def test_lru_cache():
    from core.cache import LRUCache
    cache = LRUCache(maxsize=3, ttl=60)
    cache.set("a", "b", "value1")
    result = cache.get("a", "b")
    assert result == "value1"
    assert cache.get("x", "y") is None
    assert cache.size() == 1


def test_lru_cache_eviction():
    from core.cache import LRUCache
    cache = LRUCache(maxsize=2, ttl=60)
    cache.set("k1", "val1")
    cache.set("k2", "val2")
    cache.set("k3", "val3")  # should evict k1
    assert cache.size() == 2


# ── Database ─────────────────────────────────────────────────────────
def test_db_init():
    import tempfile, os
    tmp = tempfile.mktemp(suffix=".db")
    os.environ["DB_PATH"] = tmp
    try:
        from db.database import init_db, get_connection
        init_db()
        conn = get_connection()
        tables = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()
        names = {t["name"] for t in tables}
        assert "documents" in names
        assert "pages" in names
        assert "summaries" in names
        assert "questions" in names
        assert "flashcards" in names
        conn.close()
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
        del os.environ["DB_PATH"]


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
