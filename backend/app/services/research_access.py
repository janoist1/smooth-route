"""Personal research-access codes: generation, hashing, lookup, abuse limits.

A code is ``secrets.token_urlsafe(24)`` (192 random bits, 32 url-safe chars).
Only ``sha256(code)`` is stored, in ``research_access``. With that much
entropy a fast hash is enough: there is nothing to brute-force offline.

Lookups are cached per process for ``CACHE_TTL_S`` (Vercel functions are
short-lived), so a revocation takes effect within that time after it reaches
the database (``publish.py --access-only`` for the public site): a warm
instance that validated a code just before the revoke keeps honouring it for
up to 60 s. Accepted trade-off (docs/SECURITY.md); restart the backend
deployment for an instant cut-off.
"""
from __future__ import annotations

import hashlib
import logging
import re
import secrets
import threading
import time
from collections import deque
from typing import Callable, Optional

from sqlalchemy import text

log = logging.getLogger(__name__)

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
            # DB trouble (e.g. the read-only role lacks SELECT on research_access):
            # no Közút data, the public answer still works, but never silently.
            log.exception("research-access lookup failed; treating the code as invalid")
            return False
        with self._lock:
            if len(self._cache) >= _MAX_TRACKED_CLIENTS:
                self._cache.clear()
            self._cache[key] = (valid, now)
        return valid

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()


class InvalidAttemptLimiter:
    """Per-client sliding window of invalid codes (per process, best effort).

    A lookup reserves its slot *before* the DB check (``try_reserve``) and
    settles it after (``finish``), so N concurrent requests with N different
    codes cannot all slip under the cap: a pending distinct code counts like
    a failure until it resolves. Concurrent requests carrying the same code
    share one reservation (a page load fires several queries at once).
    """

    def __init__(self, limit: int = MAX_INVALID_PER_WINDOW, window_s: float = INVALID_WINDOW_S,
                 clock: Callable[[], float] = time.monotonic):
        self._limit, self._window, self._clock = limit, window_s, clock
        self._hits: dict[str, deque[float]] = {}
        self._pending: dict[str, dict[str, int]] = {}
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

    def _used(self, client: str, now: float) -> int:
        hits = self._recent(client, now)
        return (len(hits) if hits else 0) + len(self._pending.get(client, ()))

    def blocked(self, client: str) -> bool:
        with self._lock:
            return self._used(client, self._clock()) >= self._limit

    def try_reserve(self, client: str, key: str) -> bool:
        """Atomically claim a slot for checking ``key``; False = rate limited."""
        with self._lock:
            pending = self._pending.get(client)
            if pending and key in pending:
                pending[key] += 1
                return True
            if self._used(client, self._clock()) >= self._limit:
                return False
            if client not in self._pending and len(self._pending) >= _MAX_TRACKED_CLIENTS:
                return False  # pathological fan-out: fail closed (no Közút data)
            self._pending.setdefault(client, {})[key] = 1
            return True

    def finish(self, client: str, key: str, valid: bool) -> None:
        """Release a reservation; an invalid result becomes a recorded failure."""
        with self._lock:
            pending = self._pending.get(client)
            if pending and key in pending:
                pending[key] -= 1
                if pending[key] <= 0:
                    del pending[key]
                if not pending:
                    del self._pending[client]
        if not valid:
            self.record_invalid(client)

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
            self._pending.clear()


_shared_checker: Optional[AccessChecker] = None
_shared_lock = threading.Lock()


def shared_checker() -> AccessChecker:
    """The process-wide checker the middleware uses; the admin API clears it
    on revoke so this instance stops honouring the code at once."""
    global _shared_checker
    with _shared_lock:
        if _shared_checker is None:
            from app.core.config import settings

            # The public deploy connects read-only: last_seen is local only.
            def lookup(code_hash: str) -> bool:
                found = lookup_active(code_hash, touch=not settings.PUBLIC_READ_ONLY)
                if not found:
                    _log_miss()
                return found

            _shared_checker = AccessChecker(lookup)
        return _shared_checker


# --- diagnostics ---------------------------------------------------------------
# A well-formed code that is not found is either a wrong/revoked code or a
# deploy that reads a different database than the one the admin page writes
# (another Neon branch / database, a role without SELECT). Log, at most once a
# minute per instance, WHICH database the lookup saw: host, database, role,
# Neon branch (timeline) and the number of active codes. Never the code or
# the URL. The admin page shows the same for both connections.

MISS_LOG_INTERVAL_S = 60.0
_last_miss_log = [float("-inf")]
_miss_lock = threading.Lock()


def _short_error(exc: BaseException) -> str:
    orig = getattr(exc, "orig", None) or exc
    first = (str(orig).strip().splitlines() or [""])[0]
    return f"{type(orig).__name__}: {first}"[:300]


def describe_access_db(session_factory) -> dict:
    """Which database a connection reaches and what it sees in research_access.
    Safe to log and to show admins: no credentials, no codes."""
    info: dict = {"host": None, "database": None, "user": None, "branch": None,
                  "active_codes": None, "error": None}
    bind = getattr(session_factory, "kw", {}).get("bind")
    url = getattr(bind, "url", None)
    if url is not None:
        info["host"] = url.host
        info["database"] = url.database
    db = session_factory()
    try:
        try:
            row = db.execute(text(
                "SELECT current_database() AS d, current_user AS u, "
                "current_setting('neon.timeline_id', true) AS b")).one()
            info.update(database=row.d, user=row.u, branch=row.b)
        except Exception:
            db.rollback()  # not Postgres / no Neon GUC: keep what the URL says
        try:
            info["active_codes"] = db.execute(text(
                "SELECT count(*) FROM research_access WHERE revoked_at IS NULL")).scalar()
        except Exception as exc:
            db.rollback()
            info["error"] = _short_error(exc)
    except Exception as exc:  # cannot even connect
        info["error"] = _short_error(exc)
    finally:
        db.close()
    return info


def _log_miss() -> None:
    now = time.monotonic()
    with _miss_lock:
        if now - _last_miss_log[0] < MISS_LOG_INTERVAL_S:
            return
        _last_miss_log[0] = now
    try:
        from app.core.database import SessionLocal

        info = describe_access_db(SessionLocal)
    except Exception as exc:  # diagnostics must never break a request
        info = {"error": _short_error(exc)}
    log.warning("research-access code not found; lookup db: %s",
                " ".join(f"{k}={v}" for k, v in info.items()))
