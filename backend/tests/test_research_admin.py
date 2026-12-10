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


# ---- live bug 2026-12-11: issued code not honoured (real lookup, no stub) ------

HEALTH = "{ researchAccessHealth { connection database activeCodes error } }"


def _probe_app():
    from starlette.applications import Starlette
    from starlette.responses import JSONResponse
    from starlette.routing import Route
    from starlette.testclient import TestClient

    from app.core.kozut_access import kozut_enabled
    from app.core.research_access_middleware import ResearchAccessMiddleware

    async def probe(request):
        return JSONResponse({"kozut": kozut_enabled()})

    app = Starlette(routes=[Route("/graphql", probe, methods=["POST"])])
    app.add_middleware(ResearchAccessMiddleware)  # the real shared checker + lookup_active
    return TestClient(app)


@pytest.fixture
def fresh_checker(monkeypatch):
    monkeypatch.setattr(research_access, "_shared_checker", None)
    monkeypatch.setattr(research_access, "_last_miss_log", [float("-inf")])
    yield
    research_access._shared_checker = None


def test_a_code_issued_on_the_admin_page_unlocks_kozut(db, fresh_checker, monkeypatch):
    # Public deploy shape: admin writes through its own URL, the site reads
    # through DATABASE_URL, both reaching the same database.
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    monkeypatch.setattr(settings, "RESEARCH_ADMIN_DATABASE_URL", "postgresql://admin-role")
    code = run(read_schema, CREATE, ADMIN, n="Teszt").data["createResearchParticipant"]["code"]
    client = _probe_app()
    assert client.post("/graphql", headers={"X-Research-Access": code}).json() == {"kozut": True}
    assert client.post("/graphql").json() == {"kozut": False}
    health = run(read_schema, HEALTH, ADMIN).data["researchAccessHealth"]
    assert [(h["connection"], h["activeCodes"], h["error"]) for h in health] == [
        ("web", 1, None), ("admin", 1, None)]


def test_split_databases_are_visible_in_health_and_logs(db, fresh_checker, monkeypatch, tmp_path, caplog):
    # The suspected live failure: the admin page writes one database, the code
    # check reads another (other Neon branch/database). The code is "not
    # found"; the log and the admin health check say which database was read.
    other = create_engine(f"sqlite:///{tmp_path / 'other.db'}")
    ResearchAccess.__table__.create(other)
    from app.core import database

    monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=other))
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    monkeypatch.setattr(settings, "RESEARCH_ADMIN_DATABASE_URL", "postgresql://admin-role")
    code = run(read_schema, CREATE, ADMIN, n="Teszt").data["createResearchParticipant"]["code"]
    with caplog.at_level("WARNING", logger="app.services.research_access"):
        assert _probe_app().post("/graphql", headers={"X-Research-Access": code}).json() == {"kozut": False}
    assert "research-access code not found" in caplog.text
    assert "other.db" in caplog.text and "active_codes=0" in caplog.text
    assert code not in caplog.text
    health = {h["connection"]: h for h in run(read_schema, HEALTH, ADMIN).data["researchAccessHealth"]}
    assert health["web"]["activeCodes"] == 0 and health["admin"]["activeCodes"] == 1
    assert health["web"]["database"] != health["admin"]["database"]
    other.dispose()


def test_health_reports_an_unreadable_table_instead_of_hiding_it(db, fresh_checker, monkeypatch, tmp_path):
    empty = create_engine(f"sqlite:///{tmp_path / 'no_table.db'}")
    from app.core import database

    monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=empty))
    (web,) = run(schema, HEALTH, ADMIN).data["researchAccessHealth"]  # local: one connection
    assert web["activeCodes"] is None and "research_access" in web["error"]
    assert codes(run(read_schema, HEALTH, None)) == ["FORBIDDEN"]
    empty.dispose()
