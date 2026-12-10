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
class ResearchAdminQuery:
    @strawberry.field(permission_classes=[IsAdmin])
    async def research_participants(self) -> list[ResearchParticipant]:
        """Invited research participants, active first (admin only)."""
        return [_out(p) for p in await _call(svc.list_participants)]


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
