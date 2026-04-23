"""
model_loader.py – LearnForge
Warms models in background thread at startup.
NEVER blocks the request path.
"""
import threading, logging
logger = logging.getLogger(__name__)
_status = {"ollama":False,"embedder":False,"whisper":False,"bart":False}
_lock   = threading.Lock()

def preload_all(background=True):
    if background:
        threading.Thread(target=_load, daemon=True, name="model-preload").start()
    else:
        _load()

def get_status():
    with _lock: return dict(_status)

def _set(k,v):
    with _lock: _status[k]=v

def _load():
    logger.info("=== Model preload starting ===")
    # 1. Ollama check
    try:
        from core.ollama_client import is_available, get_model
        ok = is_available(force_check=True)
        _set("ollama", ok)
        logger.info(f"{'✓' if ok else '✗'} Ollama: {get_model() if ok else 'not available'}")
    except Exception as e:
        logger.warning(f"Ollama check failed: {e}")

    # 2. sentence-transformers
    try:
        from services.concept_linker import get_embed_model
        get_embed_model()
        _set("embedder", True)
        logger.info("✓ sentence-transformers ready")
    except Exception as e:
        logger.warning(f"sentence-transformers failed: {e}")

    # 3. BART (only if Ollama not available — warm for fallback)
    ollama_ok = _status.get("ollama", False)
    if not ollama_ok:
        try:
            from services.summarizer import warmup_bart
            warmup_bart()
            _set("bart", True)
            logger.info("✓ BART warmed (Ollama unavailable)")
        except Exception as e:
            logger.warning(f"BART warmup failed: {e}")

    # 4. Whisper check
    try:
        import whisper
        _set("whisper", True)
        logger.info("✓ Whisper available")
    except Exception:
        logger.info("  Whisper not installed")

    logger.info("=== Model preload done ===")
