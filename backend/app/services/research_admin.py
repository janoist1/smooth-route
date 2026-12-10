"""Research-participant admin: list, invite (create a code), revoke.

Each environment manages its own ``research_access`` table (live = Neon,
local = the local DB); nothing is copied between them. Writes go through
``RESEARCH_ADMIN_DATABASE_URL`` when it is set: on the public deploy that is a
least-privilege role (SELECT/INSERT/UPDATE on research_access only), because
the normal web connection is read-only. Locally the normal DB is used.

Security (docs/SECURITY.md, research access codes):
- the code is generated here, returned once and stored only as SHA-256;
- every change is audit-logged (who, when, which participant, never the code)
  in the log and in the row (created_by / revoked_by);
- changes are rate-limited per admin (in-process, best effort);
- callers are Clerk-authenticated admins with a bearer token (no cookies, so
  no CSRF surface); the GraphQL layer enforces that.
"""
from __future__ import annotations

import datetime as dt
import logging
import re
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable, Optional

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.services.research_access import (
    describe_access_db,
    generate_code,
    hash_code,
    shared_checker,
)

audit_log = logging.getLogger("research_access.audit")

MAX_NAME_CHARS = 120
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
# Admin changes per admin per window (invites + revokes together).
MAX_CHANGES_PER_WINDOW = 30
CHANGE_WINDOW_S = 600.0
MAX_LISTED = 500


class ResearchAdminError(Exception):
    """A refusal the admin should see (bad input, limit, not configured)."""

    def __init__(self, message: str, code: str):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Participant:
    id: int
    name: str
    created_at: dt.datetime
    last_seen_at: Optional[dt.datetime]
    revoked_at: Optional[dt.datetime]
    created_by: Optional[str]
    revoked_by: Optional[str]

    @property
    def active(self) -> bool:
        return self.revoked_at is None


# --- DB access ---------------------------------------------------------------

_admin_factory: Optional[sessionmaker] = None
_factory_lock = threading.Lock()


def _session_factory() -> sessionmaker:
    global _admin_factory
    url = settings.RESEARCH_ADMIN_DATABASE_URL
    if not url:
        if settings.PUBLIC_READ_ONLY:
            raise ResearchAdminError(
                "Research admin is not configured on this deploy "
                "(RESEARCH_ADMIN_DATABASE_URL is unset).", "UNAVAILABLE")
        from app.core.database import SessionLocal

        return SessionLocal
    with _factory_lock:
        if _admin_factory is None:
            # Small pool: a handful of admin calls, never public traffic.
            engine = create_engine(url, pool_pre_ping=True, pool_size=1, max_overflow=1)
            _admin_factory = sessionmaker(bind=engine, autoflush=False)
        return _admin_factory


def set_session_factory(factory: Optional[sessionmaker]) -> None:
    """Tests: point the admin service at another database."""
    global _admin_factory
    with _factory_lock:
        _admin_factory = factory


def _session() -> Session:
    return _session_factory()()


_COLUMNS = "id, label, created_at, last_seen_at, revoked_at, created_by, revoked_by"


def _participant(row) -> Participant:
    return Participant(
        id=row.id, name=row.label or "", created_at=_as_dt(row.created_at),
        last_seen_at=_as_dt(row.last_seen_at), revoked_at=_as_dt(row.revoked_at),
        created_by=row.created_by, revoked_by=row.revoked_by,
    )


def _as_dt(value):
    # sqlite (tests) returns text timestamps
    if isinstance(value, str):
        return dt.datetime.fromisoformat(value)
    return value


# --- rate limit --------------------------------------------------------------

class ChangeLimiter:
    def __init__(self, limit: int = MAX_CHANGES_PER_WINDOW, window_s: float = CHANGE_WINDOW_S,
                 clock: Callable[[], float] = time.monotonic):
        self._limit, self._window, self._clock = limit, window_s, clock
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def take(self, actor: str) -> None:
        now = self._clock()
        with self._lock:
            hits = self._hits.setdefault(actor, deque())
            while hits and now - hits[0] >= self._window:
                hits.popleft()
            if len(hits) >= self._limit:
                raise ResearchAdminError(
                    "Too many participant changes; try again in a few minutes.", "RATE_LIMITED")
            hits.append(now)

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = ChangeLimiter()


# --- operations --------------------------------------------------------------

def clean_name(name: str) -> str:
    name = " ".join((name or "").split())
    if not name:
        raise ResearchAdminError("A name is required.", "BAD_USER_INPUT")
    if len(name) > MAX_NAME_CHARS or _CONTROL_RE.search(name):
        raise ResearchAdminError(f"The name must be at most {MAX_NAME_CHARS} plain characters.",
                                 "BAD_USER_INPUT")
    return name


def list_participants() -> list[Participant]:
    with _session() as db:
        rows = db.execute(text(
            f"SELECT {_COLUMNS} FROM research_access "
            "ORDER BY (revoked_at IS NULL) DESC, created_at DESC, id DESC LIMIT :n"),
            {"n": MAX_LISTED}).all()
    return [_participant(r) for r in rows]


def create_participant(name: str, actor: str) -> tuple[Participant, str]:
    """Issue a code for ``name``. Returns the row and the code: the only time
    the code exists outside the participant's browser."""
    name = clean_name(name)
    limiter.take(actor)
    code = generate_code()
    with _session() as db:
        clash = db.execute(text(
            "SELECT id FROM research_access WHERE label = :n AND revoked_at IS NULL"),
            {"n": name}).first()
        if clash:
            raise ResearchAdminError(
                f"{name} already has an active code; revoke it first.", "BAD_USER_INPUT")
        row = db.execute(text(
            "INSERT INTO research_access (code_hash, label, created_by) VALUES (:h, :n, :a) "
            f"RETURNING {_COLUMNS}"), {"h": hash_code(code), "n": name, "a": actor}).one()
        db.commit()
    participant = _participant(row)
    audit_log.info("research_access invite actor=%s participant_id=%s name=%r",
                   actor, participant.id, name)
    return participant, code


def revoke_participant(participant_id: int, actor: str) -> Participant:
    limiter.take(actor)
    with _session() as db:
        row = db.execute(text(
            "UPDATE research_access SET revoked_at = now(), revoked_by = :a "
            f"WHERE id = :id AND revoked_at IS NULL RETURNING {_COLUMNS}"),
            {"id": participant_id, "a": actor}).first()
        if row is None:
            exists = db.execute(text(f"SELECT {_COLUMNS} FROM research_access WHERE id = :id"),
                                {"id": participant_id}).first()
            if exists is None:
                raise ResearchAdminError("No such participant.", "NOT_FOUND")
            return _participant(exists)  # already revoked: idempotent
        db.commit()
    # This instance stops honouring the code now; others within the cache TTL.
    shared_checker().clear()
    participant = _participant(row)
    audit_log.info("research_access revoke actor=%s participant_id=%s name=%r",
                   actor, participant.id, participant.name)
    return participant


def access_health() -> list[tuple[str, dict]]:
    """Both connections side by side: "web" (the code check, DATABASE_URL) and
    "admin" (this page's writes). Different host/branch/database or active
    counts mean the codes you issue are not the ones the site checks."""
    from app.core.database import SessionLocal

    out = [("web", describe_access_db(SessionLocal))]
    try:
        factory = _session_factory()
    except ResearchAdminError as exc:
        out.append(("admin", {"error": str(exc)}))
    else:
        if settings.RESEARCH_ADMIN_DATABASE_URL:  # locally both are the same DB
            out.append(("admin", describe_access_db(factory)))
    return out
