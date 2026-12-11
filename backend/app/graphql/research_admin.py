"""Admin GraphQL for research participants (Közút research-access codes).

The only mutations the public read-only deploy serves, and only to admins
(Clerk bearer token + ADMIN_USER_IDS there). Logic: services/research_admin.py.
"""
from __future__ import annotations

import datetime as dt
from typing import Optional

import strawberry
from graphql import GraphQLError
from starlette.concurrency import run_in_threadpool

from app.graphql.permissions import IsAdmin
from app.services import research_admin as svc


@strawberry.type
class ResearchParticipant:
    id: int
    name: str
    created_at: dt.datetime
    # Live (Neon) stays null: the public API connects read-only and never
    # records use; the local backend fills it.
    last_seen_at: Optional[dt.datetime]
    revoked_at: Optional[dt.datetime]
    active: bool
    created_by: Optional[str]
    revoked_by: Optional[str]


@strawberry.type
class ResearchInvite:
    participant: ResearchParticipant
    # Shown once: only its hash is stored.
    code: str


@strawberry.type
class ResearchAccessDb:
    """Which database one connection reaches (no credentials)."""
    # "web" = the code check (DATABASE_URL), "admin" = this page's writes.
    connection: str
    host: Optional[str]
    database: Optional[str]
    user: Optional[str]
    # Neon timeline id: equal on both rows = the same branch.
    branch: Optional[str]
    active_codes: Optional[int]
    error: Optional[str]


def _out(p: svc.Participant) -> ResearchParticipant:
    return ResearchParticipant(
        id=p.id, name=p.name, created_at=p.created_at, last_seen_at=p.last_seen_at,
        revoked_at=p.revoked_at, active=p.active, created_by=p.created_by,
        revoked_by=p.revoked_by,
    )


def _actor(info: strawberry.Info) -> str:
    identity = info.context["identity"]  # IsAdmin guarantees it
    return identity.clerk_id


async def _call(fn, *args):
    try:
        return await run_in_threadpool(fn, *args)
    except svc.ResearchAdminError as exc:
        raise GraphQLError(str(exc), extensions={"code": exc.code}) from exc


@strawberry.type
class ResearchAccessStatus:
    """This request's research access (Magyar Közút data), for the client's
    "Kutatási mód" badge. No secrets: only the caller's own state."""
    # Közút-based quality is served to this request.
    active: bool
    # "code" (a valid personal code), "admin" (signed-in admin), "public"
    # (global KOZUT_PUBLIC override) or null.
    source: Optional[str]
    # A code was sent but is unknown or revoked: the client should drop it.
    code_rejected: bool


@strawberry.type
class ResearchAdminQuery:
    @strawberry.field
    def research_access(self, info: strawberry.Info) -> ResearchAccessStatus:
        """Does this request get the research data, and why (anonymous)."""
        from app.core.config import settings
        from app.graphql.context import RESEARCH_STATUS_KEY, ResearchStatus

        status = info.context.get(RESEARCH_STATUS_KEY) if isinstance(info.context, dict) else None
        if not isinstance(status, ResearchStatus):
            status = ResearchStatus(code_sent=False, code_valid=False, admin=False)
        source = ("code" if status.code_valid else "admin" if status.admin
                  else "public" if settings.KOZUT_PUBLIC else None)
        return ResearchAccessStatus(
            active=source is not None, source=source,
            code_rejected=status.code_sent and not status.code_valid,
        )

    @strawberry.field(permission_classes=[IsAdmin])
    async def research_participants(self) -> list[ResearchParticipant]:
        """Invited research participants, active first (admin only)."""
        return [_out(p) for p in await _call(svc.list_participants)]

    @strawberry.field(permission_classes=[IsAdmin])
    async def research_access_health(self) -> list[ResearchAccessDb]:
        """Admin check: the database the site's code check reads vs the one
        this page writes. If they differ, issued codes are never found."""
        rows = await _call(svc.access_health)
        return [ResearchAccessDb(
            connection=name, host=i.get("host"), database=i.get("database"),
            user=i.get("user"), branch=i.get("branch"), active_codes=i.get("active_codes"),
            error=i.get("error"),
        ) for name, i in rows]


@strawberry.type
class ResearchAdminMutation:
    @strawberry.mutation(permission_classes=[IsAdmin])
    async def create_research_participant(
        self, info: strawberry.Info, name: str,
    ) -> ResearchInvite:
        """Issue a personal code for one participant. The code is returned
        only here; build the link as `<site>/#kutatas=<code>`."""
        participant, code = await _call(svc.create_participant, name, _actor(info))
        return ResearchInvite(participant=_out(participant), code=code)

    @strawberry.mutation(permission_classes=[IsAdmin])
    async def revoke_research_participant(
        self, info: strawberry.Info, id: int,
    ) -> ResearchParticipant:
        """Revoke a participant's code (idempotent)."""
        return _out(await _call(svc.revoke_participant, id, _actor(info)))
