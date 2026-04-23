"""
cache.py
Lightweight in-process cache with TTL and LRU eviction.
Used to avoid re-running expensive model inference for identical inputs.
"""
import hashlib
import time
import threading
from collections import OrderedDict
from typing import Any, Optional

_DEFAULT_TTL   = 3600   # 1 hour
_DEFAULT_MAXSIZE = 256


class LRUCache:
    def __init__(self, maxsize: int = _DEFAULT_MAXSIZE, ttl: int = _DEFAULT_TTL):
        self._cache: OrderedDict[str, tuple] = OrderedDict()
        self._maxsize = maxsize
        self._ttl     = ttl
        self._lock    = threading.Lock()

    def _key(self, *parts) -> str:
        combined = "|".join(str(p) for p in parts)
        return hashlib.md5(combined.encode()).hexdigest()

    def get(self, *key_parts) -> Optional[Any]:
        k = self._key(*key_parts)
        with self._lock:
            if k not in self._cache:
                return None
            value, ts = self._cache[k]
            if time.time() - ts > self._ttl:
                del self._cache[k]
                return None
            self._cache.move_to_end(k)
            return value

    def set(self, *key_parts_and_value) -> None:
        # Last arg is value, rest are key parts
        *key_parts, value = key_parts_and_value
        k = self._key(*key_parts)
        with self._lock:
            if k in self._cache:
                self._cache.move_to_end(k)
            self._cache[k] = (value, time.time())
            if len(self._cache) > self._maxsize:
                self._cache.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()

    def size(self) -> int:
        with self._lock:
            return len(self._cache)


# Module-level shared caches
summary_cache   = LRUCache(maxsize=512,  ttl=7200)   # 2 hr
embedding_cache = LRUCache(maxsize=1024, ttl=86400)  # 24 hr
topic_cache     = LRUCache(maxsize=256,  ttl=3600)   # 1 hr
