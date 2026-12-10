"""Personal research-access codes: generation, hashing, lookup, abuse limits.

A code is ``secrets.token_urlsafe(24)`` (192 random bits, 32 url-safe chars).
Only ``sha256(code)`` is stored, in ``research_access``. With that much
entropy a fast hash is enough: there is nothing to brute-force offline.

Lookups are cached per process for ``CACHE_TTL_S`` (Vercel functions are
short-lived), so a revocation takes effect within that time after it reaches
the database (``publish.py --access-only`` for the public site).
"""
from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from collections import deque
from typing import Callable, Optional

from sqlalchemy import text

CODE_BYTES = 24  # 192 bits
CACHE_TTL_S = 60.0
_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{22,128}$")

# Invalid-code limiter: at most this many bad codes per client in the window;
# after that, every request carrying the header gets 429 until it cools down.
MAX_INVALID_PER_WINDOW = 10
INVALID_WINDOW_S = 600.0
_MAX_TRACKED_CLIENTS = 10_000


def generate_code() -> str:
    return secrets.token_urlsafe(CODE_BYTES)


def hash_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def plausible_code(code: str) -> bool:
    """Shape check before any DB work (length + url-safe alphabet)."""
    return bool(_CODE_RE.match(code))


def lookup_active(code_hash: str, *, touch: bool) -> bool:
    """True if a non-revoked row has this hash. ``touch`` updates last_seen_at
    (local full backend only: the public deploy connects read-only)."""
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        row = db.execute(
            text("SELECT id FROM research_access WHERE code_hash = :h AND revoked_at IS NULL"),
            {"h": code_hash},
        ).first()
        if row is not None and touch:
            db.execute(text("UPDATE research_access SET last_seen_at = now() WHERE id = :id"),
                       {"id": row.id})
            db.commit()
        return row is not None
    finally:
        db.close()


class AccessChecker:
    """Cached code validation (positive and negative results, per process)."""

    def __init__(self, lookup: Callable[[str], bool], ttl_s: float = CACHE_TTL_S,
                 clock: Callable[[], float] = time.monotonic):
        self._lookup, self._ttl, self._clock = lookup, ttl_s, clock
        self._cache: dict[str, tuple[bool, float]] = {}
        self._lock = threading.Lock()

    def is_valid(self, code: str) -> bool:
        if not plausible_code(code):
            return False
        key = hash_code(code)
        now = self._clock()
        with self._lock:
            hit = self._cache.get(key)
            if hit is not None and now - hit[1] < self._ttl:
                return hit[0]
        try:
            valid = self._lookup(key)
        except Exception:
            return False  # DB trouble: no Közút data, the public answer still works
        with self._lock:
            if len(self._cache) >= _MAX_TRACKED_CLIENTS:
                self._cache.clear()
            self._cache[key] = (valid, now)
        return valid

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()


class InvalidAttemptLimiter:
    """Per-client sliding window of invalid codes (per process, best effort)."""

    def __init__(self, limit: int = MAX_INVALID_PER_WINDOW, window_s: float = INVALID_WINDOW_S,
                 clock: Callable[[], float] = time.monotonic):
        self._limit, self._window, self._clock = limit, window_s, clock
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _recent(self, client: str, now: float) -> Optional[deque[float]]:
        hits = self._hits.get(client)
        if hits is None:
            return None
        while hits and now - hits[0] >= self._window:
            hits.popleft()
        if not hits:
            del self._hits[client]
            return None
        return hits

    def blocked(self, client: str) -> bool:
        with self._lock:
            hits = self._recent(client, self._clock())
            return hits is not None and len(hits) >= self._limit

    def record_invalid(self, client: str) -> None:
        now = self._clock()
        with self._lock:
            if client not in self._hits and len(self._hits) >= _MAX_TRACKED_CLIENTS:
                self._hits.clear()
            hits = self._recent(client, now) or self._hits.setdefault(client, deque())
            hits.append(now)

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()
