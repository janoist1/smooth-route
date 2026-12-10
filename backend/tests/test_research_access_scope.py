"""Research access must reach the resolvers even when the ASGI server runs the
app in a context where the middleware's context variable is not visible.

Live bug 2026-12-11 (Vercel Python runtime): the middleware validated the code
(valid=True) but `kozut_enabled()` in the resolvers stayed False. The verdict
now travels in the ASGI scope and is re-applied around GraphQL execution.
"""
import asyncio
import contextvars

import httpx
import pytest

from app.core.config import settings
from app.core.research_access_middleware import ResearchAccessMiddleware
from app.graphql import queries
from app.graphql.context import AuthGraphQL
from app.graphql.schema import read_schema, schema
from app.services import segment_read
from app.services.research_access import AccessChecker, InvalidAttemptLimiter, hash_code

VALID = "v" * 32
QUERY = {"query": "{ roadSegments(bbox: [19.35, 47.58, 19.45, 47.62], zoom: 14) { id } }"}


class IsolatedContext:
    """Runs the wrapped app in a brand-new contextvars.Context: nothing the
    outer middleware put into a context variable is visible inside (what the
    Vercel runtime effectively did)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        await asyncio.create_task(self.app(scope, receive, send), context=contextvars.Context())


@pytest.fixture
def seen(monkeypatch):
    monkeypatch.setattr(settings, "KOZUT_PUBLIC", False)
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", False)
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
    return calls


def _post(app, headers=None):
    async def go():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
            return await client.post("/graphql", json=QUERY, headers=headers or {})
    return asyncio.run(go())


def _stack(gql_schema):
    graphql = AuthGraphQL(gql_schema)
    return ResearchAccessMiddleware(
        IsolatedContext(graphql),
        checker=AccessChecker(lambda h: h == hash_code(VALID)),
        limiter=InvalidAttemptLimiter(),
    )


@pytest.mark.parametrize("gql_schema", [schema, read_schema], ids=["full", "public"])
def test_valid_code_reaches_resolvers_without_the_context_variable(seen, gql_schema):
    app = _stack(gql_schema)
    res = _post(app, {"X-Research-Access": VALID})
    assert res.status_code == 200 and res.json()["data"] == {"roadSegments": []}
    assert seen == [True]


@pytest.mark.parametrize("headers", [None, {"X-Research-Access": "x" * 32}], ids=["no code", "bad code"])
def test_no_or_bad_code_stays_model_only(seen, headers):
    _post(_stack(read_schema), headers)
    assert seen == [False]


def test_a_stale_scope_flag_never_leaks_into_an_uncoded_request(seen):
    # A server that reuses a state dict must not carry a previous verdict.
    graphql = AuthGraphQL(read_schema)
    mw = ResearchAccessMiddleware(IsolatedContext(graphql), checker=AccessChecker(lambda h: True))

    async def call():
        state = {"research_access": True}
        scope = {"type": "http", "method": "POST", "path": "/graphql", "raw_path": b"/graphql",
                 "query_string": b"", "headers": [(b"content-type", b"application/json")],
                 "state": state, "http_version": "1.1", "scheme": "http",
                 "server": ("t", 80), "client": ("1.2.3.4", 1), "root_path": ""}
        body = httpx.Request("POST", "http://t/graphql", json=QUERY).read()
        sent = []

        async def receive():
            return {"type": "http.request", "body": body, "more_body": False}

        async def send(message):
            sent.append(message)

        await mw(scope, receive, send)
        return state

    state = asyncio.run(call())
    assert state["research_access"] is False and seen == [False]
