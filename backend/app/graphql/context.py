"""ASGI GraphQL app that resolves the caller identity into the context.

An invalid Bearer token yields identity=None plus auth_error — permissioned
fields then fail with UNAUTHENTICATED, while public fields keep working.
"""
from typing import Any, Optional, Union

from starlette.requests import Request
from starlette.responses import Response
from starlette.websockets import WebSocket
from strawberry.asgi import GraphQL
from strawberry.extensions import SchemaExtension

from app.core.auth import TokenVerificationError, resolve_identity
from app.core.kozut_access import (
    RESEARCH_STATE_KEY,
    granted_in_scope,
    research_access,
    research_access_granted,
)


class AuthGraphQL(GraphQL):
    async def get_context(
        self,
        request: Union[Request, WebSocket],
        response: Optional[Response] = None,
    ) -> dict[str, Any]:
        identity = None
        auth_error = None
        try:
            identity = resolve_identity(request.headers.get("authorization"))
        except TokenVerificationError as exc:
            auth_error = str(exc)
        return {
            "request": request,
            "response": response,
            "identity": identity,
            "auth_error": auth_error,
            # Research access for this request (ResearchAccessMiddleware's
            # verdict from the scope; the context variable as a fallback).
            # ResearchAccessExtension applies it around execution.
            RESEARCH_STATE_KEY: granted_in_scope(request.scope) or research_access_granted(),
        }


class ResearchAccessExtension(SchemaExtension):
    """Set the research-access flag around each GraphQL execution, from the
    per-request context. Resolvers and services keep calling
    ``kozut_enabled()``; the flag is now set inside the task that runs them,
    whatever the ASGI server does between the middleware and this app."""

    def on_execute(self):
        context = self.execution_context.context
        granted = isinstance(context, dict) and bool(context.get(RESEARCH_STATE_KEY, False))
        with research_access(granted or research_access_granted()):
            yield
