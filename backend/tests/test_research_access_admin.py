"""Signed-in admins see the research (Közút) data without a code, and the
`researchAccess` field tells the client why (or that its code was rejected).

Owner report 2026-12-11: signed in as admin on simaut.hu, no Közút data; a
revoked code kept the "Kutatási mód" badge on although nothing was served.
"""
import asyncio

import httpx
import pytest

from app.core import auth
from app.core.config import settings
from app.core.research_access_middleware import ResearchAccessMiddleware
from app.graphql import queries
from app.graphql.context import AuthGraphQL
from app.graphql.schema import read_schema
from app.services import segment_read
from app.services.research_access import AccessChecker, InvalidAttemptLimiter, hash_code

VALID = "v" * 32
REVOKED = "r" * 32
SEGMENTS = "{ roadSegments(bbox: [19.35, 47.58, 19.45, 47.62], zoom: 14) { id } }"
STATUS = "{ researchAccess { active source codeRejected } }"


class _Verifier:
    def verify(self, token):
        if token == "admin-token":
            return {"sub": "user_admin"}
        if token == "user-token":
            return {"sub": "user_plain"}
        raise auth.TokenVerificationError("bad token")


@pytest.fixture
def seen(monkeypatch):
    monkeypatch.setattr(settings, "KOZUT_PUBLIC", False)
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    monkeypatch.setattr(settings, "AUTH_MODE", "clerk")
    monkeypatch.setattr(settings, "ADMIN_USER_IDS", "user_admin")
    auth.set_token_verifier(_Verifier())
    calls = []

    def fake_fetch(db, bbox, zoom, cfg=None):
        from app.core.kozut_access import kozut_enabled

        calls.append(kozut_enabled())
        return []

    class _Db:
        def close(self):
            pass

    monkeypatch.setattr(segment_read, "fetch_segments_in_bbox", fake_fetch)
    monkeypatch.setattr(queries, "get_db_session", lambda: _Db())
    yield calls
    auth.set_token_verifier(None)


def _post(query, headers=None):
    app = ResearchAccessMiddleware(
        AuthGraphQL(read_schema),
        checker=AccessChecker(lambda h: h == hash_code(VALID)),
        limiter=InvalidAttemptLimiter(),
    )

    async def go():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
            return await client.post("/graphql", json={"query": query}, headers=headers or {})
    return asyncio.run(go())


def _status(headers=None):
    res = _post(STATUS, headers)
    assert res.status_code == 200, res.text
    return res.json()["data"]["researchAccess"]


def test_admin_token_turns_on_research_data(seen):
    res = _post(SEGMENTS, {"Authorization": "Bearer admin-token"})
    assert res.status_code == 200 and seen == [True]
    assert res.headers["cache-control"] == "private, no-store"
    assert _status({"Authorization": "Bearer admin-token"}) == {
        "active": True, "source": "admin", "codeRejected": False}


@pytest.mark.parametrize("headers", [
    None,
    {"Authorization": "Bearer user-token"},
    {"Authorization": "Bearer forged"},
], ids=["anonymous", "non-admin", "bad token"])
def test_others_stay_model_only(seen, headers):
    _post(SEGMENTS, headers)
    assert seen == [False]
    assert _status(headers) == {"active": False, "source": None, "codeRejected": False}


def test_disabled_auth_without_a_token_does_not_grant(seen, monkeypatch):
    monkeypatch.setattr(settings, "AUTH_MODE", "disabled")
    _post(SEGMENTS)
    assert seen == [False]


def test_valid_code_reports_code(seen):
    assert _status({"X-Research-Access": VALID}) == {
        "active": True, "source": "code", "codeRejected": False}


def test_revoked_code_is_reported_rejected(seen):
    assert _status({"X-Research-Access": REVOKED}) == {
        "active": False, "source": None, "codeRejected": True}


def test_admin_with_a_revoked_code_still_gets_data_and_learns_the_code_is_dead(seen):
    assert _status({"X-Research-Access": REVOKED, "Authorization": "Bearer admin-token"}) == {
        "active": True, "source": "admin", "codeRejected": True}
