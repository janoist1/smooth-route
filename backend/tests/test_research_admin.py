"""Research-participant admin: gating (anonymous / non-admin / admin, local and
public read-only), code shown once and stored hashed, audit, rate limit."""
import asyncio
import datetime as dt

import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker

from app.core import auth
from app.core.auth import Identity
from app.core.config import settings
from app.graphql.schema import read_schema, schema
from app.models.models import ResearchAccess
from app.services import research_access, research_admin
from app.services.research_access import hash_code

ADMIN = Identity(user_id="1", clerk_id="user_admin", email=None, role="admin")
USER = Identity(user_id="2", clerk_id="user_plain", email=None, role="user")

LIST = "{ researchParticipants { id name active createdBy revokedBy lastSeenAt } }"
CREATE = ('mutation($n: String!) { createResearchParticipant(name: $n) '
          '{ code participant { id name active createdBy } } }')
REVOKE = "mutation($id: Int!) { revokeResearchParticipant(id: $id) { id active revokedBy } }"


@pytest.fixture
def db(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'access.db'}")

    @event.listens_for(engine, "connect")
    def _now(dbapi_conn, _):
        dbapi_conn.create_function("now", 0, lambda: dt.datetime(2026, 12, 10, 12, 0).isoformat(" "))

    ResearchAccess.__table__.create(engine)
    factory = sessionmaker(bind=engine)
    from app.core import database

    monkeypatch.setattr(database, "SessionLocal", factory)  # local mode
    research_admin.set_session_factory(factory)  # admin URL mode
    research_admin.limiter.clear()
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", False)
    monkeypatch.setattr(settings, "RESEARCH_ADMIN_DATABASE_URL", None)
    yield engine
    research_admin.set_session_factory(None)
    research_admin.limiter.clear()
    engine.dispose()


def run(gql_schema, query, identity, **variables):
    return asyncio.run(gql_schema.execute(
        query, variable_values=variables or None, context_value={"identity": identity}))


def codes(result):
    return [e.extensions.get("code") for e in result.errors or []]


# ---- gating -----------------------------------------------------------------

@pytest.mark.parametrize("gql_schema", [schema, read_schema], ids=["local", "public"])
@pytest.mark.parametrize("identity", [None, USER], ids=["anonymous", "non-admin"])
def test_only_admins_reach_research_admin(db, gql_schema, identity):
    for query, variables in ((LIST, {}), (CREATE, {"n": "Anna"}), (REVOKE, {"id": 1})):
        result = run(gql_schema, query, identity, **variables)
        assert codes(result) == ["FORBIDDEN"], query
    with db.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM research_access")).scalar() == 0


def test_public_admin_gets_only_these_mutations(db, monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    monkeypatch.setattr(settings, "RESEARCH_ADMIN_DATABASE_URL", "postgresql://admin-role")
    for other in ("mutation { deletePoint(id: 1) }", "mutation { quickLabel(id: 1, rqi: 3) }",
                  "{ adminStats { totalImages } }"):
        result = run(read_schema, other, ADMIN)
        assert result.errors and result.errors[0].message.startswith("Cannot query field"), other
    created = run(read_schema, CREATE, ADMIN, n="Kovács Anna")
    assert created.errors is None
    assert created.data["createResearchParticipant"]["participant"]["createdBy"] == "user_admin"


def test_public_deploy_without_admin_db_refuses_cleanly(db, monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    research_admin.set_session_factory(None)
    result = run(read_schema, CREATE, ADMIN, n="Anna")
    assert codes(result) == ["UNAVAILABLE"]
    assert "RESEARCH_ADMIN_DATABASE_URL" in result.errors[0].message


# ---- behaviour ----------------------------------------------------------------

def test_invite_shows_the_code_once_and_stores_only_its_hash(db, caplog):
    with caplog.at_level("INFO", logger="research_access.audit"):
        created = run(schema, CREATE, ADMIN, n="  Kovács   Anna ")
    invite = created.data["createResearchParticipant"]
    code = invite["code"]
    assert research_access.plausible_code(code)
    assert invite["participant"] == {"id": 1, "name": "Kovács Anna", "active": True,
                                     "createdBy": "user_admin"}
    with db.connect() as conn:
        row = conn.execute(text("SELECT code_hash, label FROM research_access")).one()
    assert row.code_hash == hash_code(code) and code not in str(row)
    # Audit: who + which participant, never the code.
    assert "actor=user_admin" in caplog.text and "participant_id=1" in caplog.text
    assert code not in caplog.text

    listed = run(schema, LIST, ADMIN).data["researchParticipants"]
    assert listed == [{"id": 1, "name": "Kovács Anna", "active": True, "createdBy": "user_admin",
                       "revokedBy": None, "lastSeenAt": None}]
    assert code not in str(listed)

    again = run(schema, CREATE, ADMIN, n="Kovács Anna")
    assert codes(again) == ["BAD_USER_INPUT"]  # one active code per name


def test_revoke_is_audited_idempotent_and_clears_this_instance_cache(db, caplog):
    run(schema, CREATE, ADMIN, n="Béla")
    checker = research_access.shared_checker()
    cleared = []
    original = checker.clear
    checker.clear = lambda: cleared.append(1) or original()
    try:
        with caplog.at_level("INFO", logger="research_access.audit"):
            revoked = run(schema, REVOKE, ADMIN, id=1)
    finally:
        checker.clear = original
    assert revoked.data["revokeResearchParticipant"] == {"id": 1, "active": False,
                                                        "revokedBy": "user_admin"}
    assert cleared == [1]
    assert "research_access revoke actor=user_admin participant_id=1" in caplog.text
    assert run(schema, REVOKE, ADMIN, id=1).data["revokeResearchParticipant"]["active"] is False
    assert codes(run(schema, REVOKE, ADMIN, id=99)) == ["NOT_FOUND"]


@pytest.mark.parametrize("name", ["", "   ", "x" * 121, "a\x07b"])
def test_names_are_validated(db, name):
    assert codes(run(schema, CREATE, ADMIN, n=name)) == ["BAD_USER_INPUT"]


def test_admin_changes_are_rate_limited(db, monkeypatch):
    monkeypatch.setattr(research_admin, "limiter", research_admin.ChangeLimiter(limit=2))
    assert run(schema, CREATE, ADMIN, n="A").errors is None
    assert run(schema, REVOKE, ADMIN, id=1).errors is None
    assert codes(run(schema, CREATE, ADMIN, n="B")) == ["RATE_LIMITED"]


# ---- identity on the public deploy -------------------------------------------

class _Verifier:
    def verify(self, token):
        return {"sub": token}


def _no_db():
    raise AssertionError("the public deploy must not touch the users table")


def test_public_identity_uses_admin_user_ids_and_never_writes(monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    monkeypatch.setattr(settings, "AUTH_MODE", "clerk")
    monkeypatch.setattr(settings, "ADMIN_USER_IDS", "user_admin, user_other")
    auth.set_token_verifier(_Verifier())
    try:
        admin = auth.resolve_identity("Bearer user_admin", session_factory=_no_db)
        plain = auth.resolve_identity("Bearer user_plain", session_factory=_no_db)
        assert auth.resolve_identity(None, session_factory=_no_db) is None
    finally:
        auth.set_token_verifier(None)
    assert admin.is_admin and admin.clerk_id == "user_admin"
    assert not plain.is_admin


def test_local_admin_user_ids_add_to_the_db_role(monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", False)
    monkeypatch.setattr(settings, "AUTH_MODE", "clerk")
    monkeypatch.setattr(settings, "ADMIN_USER_IDS", "user_admin")
    monkeypatch.setattr(auth, "provision_user",
                        lambda session, clerk_id, email: type("U", (), {
                            "id": 5, "clerk_id": clerk_id, "email": None, "role": "user"})())

    class _Session:
        def close(self):
            pass

    auth.set_token_verifier(_Verifier())
    try:
        assert auth.resolve_identity("Bearer user_admin", session_factory=_Session).is_admin
        assert not auth.resolve_identity("Bearer user_x", session_factory=_Session).is_admin
    finally:
        auth.set_token_verifier(None)
