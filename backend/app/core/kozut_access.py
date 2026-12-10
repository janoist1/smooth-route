"""Who gets the Magyar Közút data on this request.

Közút measurements are licensed for research. They reach a response only
when ``KOZUT_PUBLIC`` is on (global override, default off) or the request
carries a valid personal research-access code (X-Research-Access header,
checked by ``app.core.research_access_middleware``). Everything that serves
Közút-derived quality asks ``kozut_enabled()``; without access the response
is the model-only answer.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from typing import Iterator

from app.core.config import settings

RESEARCH_ACCESS_HEADER = "x-research-access"
# The middleware's verdict also travels in the ASGI scope (request.state), so
# it never depends on a context variable crossing the middleware -> app
# boundary: on Vercel's Python runtime it did not (2026-12-11). The GraphQL
# layer re-applies it around each execution
# (app.graphql.context.ResearchAccessExtension).
RESEARCH_STATE_KEY = "research_access"

_research_access: ContextVar[bool] = ContextVar("research_access", default=False)


def kozut_enabled() -> bool:
    return bool(settings.KOZUT_PUBLIC) or _research_access.get()


def research_access_granted() -> bool:
    """True only for a request with a valid code (not the global override)."""
    return _research_access.get()


@contextmanager
def research_access(granted: bool) -> Iterator[None]:
    """Mark the current request (context) as having research access."""
    token = _research_access.set(granted)
    try:
        yield
    finally:
        _research_access.reset(token)


def granted_in_scope(scope) -> bool:
    """The middleware's verdict for this request, read from the ASGI scope."""
    state = scope.get("state") if isinstance(scope, dict) else None
    if isinstance(state, dict):
        return bool(state.get(RESEARCH_STATE_KEY, False))
    return bool(getattr(state, RESEARCH_STATE_KEY, False))

