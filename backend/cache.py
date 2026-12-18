"""Thread-safe in-memory TTL cache for Cloud Monitoring dashboard queries."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from typing import Generic, Optional, Tuple, TypeVar

T = TypeVar("T")


@dataclass
class CacheEntry(Generic[T]):
    value: T
    created_at: float
    expires_at: float


class TTLCache(Generic[T]):
    """Simple bounded in-memory TTL cache (safe across Cloud Run request concurrency)."""

    def __init__(self, ttl_seconds: int = 60, max_entries: int = 128) -> None:
        self._ttl_seconds = max(0, ttl_seconds)
        self._max_entries = max(1, max_entries)
        self._store: dict[str, CacheEntry[T]] = {}
        self._lock = threading.Lock()

    def get(self, key: str) -> Optional[Tuple[T, float]]:
        """Return (value, age_seconds) if present and unexpired, else None."""
        if self._ttl_seconds <= 0:
            return None
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            if now >= entry.expires_at:
                del self._store[key]
                return None
            return entry.value, max(0.0, now - entry.created_at)

    def set(self, key: str, value: T) -> None:
        """Store a value with TTL expiration and LRU-like oldest eviction if full."""
        if self._ttl_seconds <= 0:
            return
        now = time.monotonic()
        with self._lock:
            if len(self._store) >= self._max_entries and key not in self._store:
                oldest_key = min(self._store, key=lambda k: self._store[k].created_at)
                del self._store[oldest_key]
            self._store[key] = CacheEntry(
                value=value,
                created_at=now,
                expires_at=now + self._ttl_seconds,
            )

    def clear(self) -> None:
        """Purge all cached items."""
        with self._lock:
            self._store.clear()
