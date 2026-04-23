"""
ollama_client.py – LearnForge
Ollama / Llama-3 client with:
  - Reasonable per-request timeout (60s, not 180s)
  - Fast availability check cached for 60s
  - Chunked map-reduce for large documents
  - Retry with back-off
  - JSON structured output mode
"""
import re, json, time, logging, urllib.request, urllib.error
from typing import Any, Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

# ── Config ─────────────────────────────────────────────────────────────
OLLAMA_BASE   = "http://localhost:11434"
PRIMARY       = "llama3"
FALLBACKS     = ["llama3:8b", "llama3.1", "llama3.2", "mistral", "llama2"]
TIMEOUT       = 90        # seconds per LLM request (reduced from 180)
CHECK_TIMEOUT = 5         # availability check timeout
MAX_RETRIES   = 1         # 1 retry on failure
RETRY_DELAY   = 1         # seconds

# Llama-3 context: 8192 tokens ≈ 5500 words safely
LLAMA_MAX_WORDS = 5_000

# Cache availability for 60 seconds to avoid repeated checks
_available:     Optional[bool] = None
_active_model:  Optional[str]  = None
_last_check:    float = 0.0
_CACHE_TTL:     float = 60.0


# ── Availability (cached) ─────────────────────────────────────────────
def is_available(force_check: bool = False) -> bool:
    global _available, _active_model, _last_check
    now = time.time()
    if not force_check and _available is not None and (now - _last_check) < _CACHE_TTL:
        return _available

    _last_check = now
    try:
        req = urllib.request.Request(f"{OLLAMA_BASE}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=CHECK_TIMEOUT) as resp:
            data   = json.loads(resp.read())
            models = [m.get("name", "") for m in data.get("models", [])]

            for candidate in [PRIMARY] + FALLBACKS:
                if any(candidate in m for m in models):
                    _active_model = candidate
                    _available    = True
                    logger.info(f"Ollama ready: {_active_model}")
                    return True

            logger.warning(f"Ollama running but no Llama model found. Available: {models}")
            logger.warning("Run: ollama pull llama3")
            _available = False
            return False

    except Exception as e:
        logger.debug(f"Ollama not reachable: {e}")
        _available = False
        return False


def get_model() -> str:
    return _active_model or PRIMARY


def reset():
    global _available, _active_model, _last_check
    _available, _active_model, _last_check = None, None, 0.0


# ── Core generate ─────────────────────────────────────────────────────
def generate(
    prompt:      str,
    system:      str   = "",
    temperature: float = 0.3,
    max_tokens:  int   = 1024,
    expect_json: bool  = False,
) -> str:
    """
    Send a prompt to Ollama. Returns text response.
    Raises RuntimeError if Ollama is unreachable or returns empty response.
    """
    if not is_available():
        raise RuntimeError("Ollama not available")

    payload: Dict[str, Any] = {
        "model":   get_model(),
        "prompt":  prompt,
        "stream":  False,
        "options": {
            "temperature":    temperature,
            "num_predict":    max_tokens,
            "num_ctx":        8192,
            "repeat_penalty": 1.1,
            "top_p":          0.9,
        },
    }
    if system:
        payload["system"] = system
    if expect_json:
        payload["format"] = "json"

    body = json.dumps(payload).encode()

    for attempt in range(MAX_RETRIES + 1):
        try:
            req = urllib.request.Request(
                f"{OLLAMA_BASE}/api/generate",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                data     = json.loads(resp.read())
                response = data.get("response", "").strip()
                if response:
                    return response
                raise ValueError("Empty response")

        except urllib.error.URLError as e:
            logger.warning(f"Ollama attempt {attempt+1}/{MAX_RETRIES+1}: {e}")
            if attempt < MAX_RETRIES:
                time.sleep(RETRY_DELAY * (2 ** attempt))
            else:
                raise RuntimeError(f"Ollama unreachable: {e}")

        except Exception as e:
            logger.warning(f"Ollama error attempt {attempt+1}: {e}")
            if attempt < MAX_RETRIES:
                time.sleep(RETRY_DELAY * (2 ** attempt))
            else:
                raise RuntimeError(f"Ollama generate failed: {e}")


def generate_json(prompt: str, system: str = "") -> Dict:
    """Generate and parse JSON response."""
    raw = generate(prompt, system=system, expect_json=True, temperature=0.1)
    raw = re.sub(r"^```(?:json)?\s*", "", raw.strip(), flags=re.MULTILINE)
    raw = re.sub(r"\s*```$",           "", raw,         flags=re.MULTILINE).strip()
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        m = re.search(r"(\{.*\}|\[.*\])", raw, re.DOTALL)
        if m:
            return json.loads(m.group(1))
        raise ValueError(f"Cannot parse JSON: {raw[:200]}")


# ── Text chunking ─────────────────────────────────────────────────────
def chunk_text(text: str, max_words: int = LLAMA_MAX_WORDS) -> List[str]:
    """Split text into chunks that fit within Llama-3's context window."""
    words = text.split()
    if len(words) <= max_words:
        return [text]

    chunks:  List[str] = []
    current: List[str] = []
    cur_wc = 0

    for para in re.split(r"\n{2,}", text):
        pw = len(para.split())

        if pw > max_words:
            # Large paragraph: split by sentence
            if current:
                chunks.append("\n\n".join(current))
                current, cur_wc = [], 0
            buf, bwc = [], 0
            for sent in re.split(r"(?<=[.!?])\s+", para):
                sw = len(sent.split())
                if bwc + sw > max_words and buf:
                    chunks.append(" ".join(buf))
                    buf, bwc = [], 0
                buf.append(sent)
                bwc += sw
            if buf:
                chunks.append(" ".join(buf))
            continue

        if cur_wc + pw > max_words and current:
            chunks.append("\n\n".join(current))
            current, cur_wc = [], 0

        current.append(para)
        cur_wc += pw

    if current:
        chunks.append("\n\n".join(current))

    logger.debug(f"chunk_text: {len(words)} words → {len(chunks)} chunks")
    return chunks


# ── Map-reduce ────────────────────────────────────────────────────────
def map_reduce(
    text:             str,
    map_prompt_fn:    Callable[[str], str],
    reduce_prompt_fn: Callable[[List[str]], str],
    system:           str   = "",
    temperature:      float = 0.3,
    max_chunk_words:  int   = LLAMA_MAX_WORDS,
) -> str:
    """
    Map-reduce for documents larger than the context window.
    Map:    run map_prompt_fn on each chunk independently
    Reduce: combine chunk outputs with reduce_prompt_fn
    """
    chunks = chunk_text(text, max_words=max_chunk_words)
    logger.info(f"map_reduce: {len(chunks)} chunk(s)")

    chunk_results: List[str] = []
    for i, chunk in enumerate(chunks):
        logger.info(f"  chunk {i+1}/{len(chunks)} ({len(chunk.split())} words)")
        try:
            result = generate(map_prompt_fn(chunk), system=system, temperature=temperature)
            chunk_results.append(result.strip())
        except Exception as e:
            logger.warning(f"  chunk {i+1} failed ({e}), using raw excerpt")
            chunk_results.append(" ".join(chunk.split()[:300]))

    if len(chunk_results) == 1:
        return chunk_results[0]

    try:
        return generate(
            reduce_prompt_fn(chunk_results),
            system=system,
            temperature=temperature,
        ).strip()
    except Exception as e:
        logger.warning(f"Reduce phase failed ({e}), joining chunks")
        return "\n\n".join(chunk_results[:3])
