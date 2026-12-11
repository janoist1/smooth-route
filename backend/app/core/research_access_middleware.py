"""Research-access gate for the Magyar Közút data (pure ASGI middleware).

Reads the personal code from the ``X-Research-Access`` header, validates it
(cached, see services/research_access.py) and marks the request so
``kozut_enabled()`` is true while it is handled. Every response varies on the
header, so no shared cache can hand a research answer to someone else, and a
request carrying a code is never stored (``Cache-Control: private, no-store``).
Clients sending too many invalid codes get 429 on further coded requests.
Requests without the header pass through untouched (model-only answers).
"""
from __future__ import annotations

import json
from typing import Optional

from starlette.concurrency import run_in_threadpool
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import settings
from app.core.kozut_access import RESEARCH_ACCESS_HEADER, RESEARCH_STATE_KEY, research_access
from app.services.research_access import (
    INVALID_WINDOW_S,
    AccessChecker,
    InvalidAttemptLimiter,
    hash_code,
    shared_checker,
)

_HEADER = RESEARCH_ACCESS_HEADER.encode()
_VARY_VALUE = "X-Research-Access"
_NO_STORE = b"private, no-store"


def _header(scope: Scope, name: bytes) -> Optional[str]:
    for key, value in scope.get("headers", []):
        if key.lower() == name:
            return value.decode("latin-1").strip()
    return None


def client_id(scope: Scope) -> str:
    """The caller for rate limiting. Behind Vercel the proxy sets the client
    address in x-real-ip / x-forwarded-for; locally the socket peer."""
    if settings.PUBLIC_READ_ONLY:
        real = _header(scope, b"x-real-ip")
        if real:
            return real
        forwarded = _header(scope, b"x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    client = scope.get("client")
    return client[0] if client else "unknown"


def _with_vary(headers: list[tuple[bytes, bytes]], *, no_store: bool) -> list[tuple[bytes, bytes]]:
    out: list[tuple[bytes, bytes]] = []
    vary_values: list[str] = []
    for key, value in headers:
        lower = key.lower()
        if lower == b"vary":
            vary_values += [v.strip() for v in value.decode("latin-1").split(",") if v.strip()]
        elif no_store and lower == b"cache-control":
            continue
        else:
            out.append((key, value))
    if _VARY_VALUE.lower() not in {v.lower() for v in vary_values}:
        vary_values.append(_VARY_VALUE)
    out.append((b"vary", ", ".join(vary_values).encode("latin-1")))
    if no_store:
        out.append((b"cache-control", _NO_STORE))
    return out


def _mark(scope: Scope, granted: bool) -> None:
    """Record the verdict in the scope (Starlette's request.state reads
    scope["state"]); the context variable alone does not reach the app on
    every ASGI server."""
    state = scope.get("state")
    if not isinstance(state, dict):
        state = {}
        scope["state"] = state
    state[RESEARCH_STATE_KEY] = granted


class ResearchAccessMiddleware:
    def __init__(self, app: ASGIApp, checker: Optional[AccessChecker] = None,
                 limiter: Optional[InvalidAttemptLimiter] = None) -> None:
        self.app = app
        self.checker = checker or shared_checker()
        self.limiter = limiter or InvalidAttemptLimiter()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        code = _header(scope, _HEADER)
        if scope.get("method") == "OPTIONS":
            code = None  # CORS preflight: no body, nothing to gate
        # A signed-in caller may get research data too (admins, see
        # app.graphql.context): never let a shared cache keep that answer.
        coded = bool(code) or bool(_header(scope, b"authorization"))

        async def send_marked(message: Message) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = _with_vary(list(message.get("headers", [])), no_store=coded)
            await send(message)

        if not code:
            _mark(scope, False)
            await self.app(scope, receive, send_marked)
            return

        client = client_id(scope)
        key = hash_code(code)
        if not self.limiter.try_reserve(client, key):
            body = json.dumps({"errors": [{
                "message": "Too many invalid research-access codes; try again later.",
                "extensions": {"code": "RATE_LIMITED"},
            }]}).encode()
            await send_marked({"type": "http.response.start", "status": 429, "headers": [
                (b"content-type", b"application/json"),
                (b"retry-after", str(int(INVALID_WINDOW_S)).encode()),
            ]})
            await send({"type": "http.response.body", "body": body})
            return

        valid = False
        try:
            valid = await run_in_threadpool(self.checker.is_valid, code)
        finally:
            self.limiter.finish(client, key, valid)
        _mark(scope, valid)
        with research_access(valid):
            await self.app(scope, receive, send_marked)
