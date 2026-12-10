"""Personal research-access codes gate the Magyar Közút data per request."""
import datetime as dt
from dataclasses import replace

import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route
from starlette.testclient import TestClient

from app.core.config import settings
from app.core.kozut_access import kozut_enabled, research_access_granted
from app.core.research_access_middleware import ResearchAccessMiddleware, client_id
from app.core.rqi_scale import SCALE
from app.models.models import ResearchAccess
from app.services.research_access import (
    MAX_INVALID_PER_WINDOW,
    AccessChecker,
    InvalidAttemptLimiter,
    generate_code,
    hash_code,
    plausible_code,
)

VALID = "v" * 32
REVOKED = "r" * 32


@pytest.fixture(autouse=True)
def flag_off(monkeypatch):
    monkeypatch.setattr(settings, "KOZUT_PUBLIC", False)
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", False)


# ---- codes -----------------------------------------------------------------

def test_codes_are_long_random_and_only_hashes_are_compared():
    codes = {generate_code() for _ in range(50)}
    assert len(codes) == 50
    assert all(len(c) >= 32 and plausible_code(c) for c in codes)  # >= 192 bits
    assert hash_code("abc") == hash_code("abc") != hash_code("abd")
    assert len(hash_code("abc")) == 64 and "abc" not in hash_code("abc")
    assert not plausible_code("short") and not plausible_code("x" * 30 + "<script>")


def test_checker_caches_and_fails_closed():
    calls = []
    now = [0.0]

    def lookup(code_hash):
        calls.append(code_hash)
        return code_hash == hash_code(VALID)

    checker = AccessChecker(lookup, ttl_s=60, clock=lambda: now[0])
    assert checker.is_valid(VALID) and checker.is_valid(VALID)
    assert calls == [hash_code(VALID)]  # cached, and never the raw code
    assert not checker.is_valid("bad")  # shape check: no lookup
    assert len(calls) == 1
    now[0] = 61
    assert checker.is_valid(VALID) and len(calls) == 2

    def broken(_):
        raise RuntimeError("db down")

    assert not AccessChecker(broken).is_valid(VALID)


def test_limiter_blocks_after_the_limit_and_cools_down():
    now = [0.0]
    limiter = InvalidAttemptLimiter(limit=3, window_s=100, clock=lambda: now[0])
    for _ in range(3):
        assert not limiter.blocked("1.2.3.4")
        limiter.record_invalid("1.2.3.4")
    assert limiter.blocked("1.2.3.4") and not limiter.blocked("5.6.7.8")
    now[0] = 101
    assert not limiter.blocked("1.2.3.4")


def test_limiter_reserves_before_the_lookup():
    limiter = InvalidAttemptLimiter(limit=3, window_s=100, clock=lambda: 0.0)
    # Three different codes in flight take all three slots; the fourth waits.
    assert all(limiter.try_reserve("c", k) for k in ("a", "b", "c"))
    assert not limiter.try_reserve("c", "d")
    # The same code again shares its reservation (parallel queries of a page).
    assert limiter.try_reserve("c", "a")
    limiter.finish("c", "a", valid=True)
    limiter.finish("c", "a", valid=True)  # valid: the slot is freed, no failure
    assert limiter.try_reserve("c", "d")
    for k in ("b", "c", "d"):
        limiter.finish("c", k, valid=False)
    assert limiter.blocked("c") and not limiter.try_reserve("c", "e")


def test_concurrent_invalid_codes_cannot_exceed_the_cap():
    import anyio
    import httpx

    limit, burst = 10, 12
    gate = anyio.Event()
    lookups = []

    def slow_lookup(code_hash):
        lookups.append(code_hash)
        anyio.from_thread.run(gate.wait)  # hold every lookup until all arrived
        return False

    async def probe(request):
        return JSONResponse({"kozut": kozut_enabled()})

    app = Starlette(routes=[Route("/graphql", probe)])
    app.add_middleware(ResearchAccessMiddleware, checker=AccessChecker(slow_lookup),
                       limiter=InvalidAttemptLimiter(limit=limit))

    async def run():
        transport = httpx.ASGITransport(app=app)
        statuses = []
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
            async def one(i):
                res = await client.get("/graphql", headers={"X-Research-Access": f"{i:02d}" + "z" * 30})
                statuses.append(res.status_code)

            async with anyio.create_task_group() as tg:
                for i in range(burst):
                    tg.start_soon(one, i)
                with anyio.fail_after(5):
                    while len(lookups) + statuses.count(429) < burst:
                        await anyio.sleep(0.01)
                gate.set()
        return statuses

    statuses = anyio.run(run)
    assert len(lookups) == limit
    assert statuses.count(429) == burst - limit


def test_lookup_errors_are_logged_not_silent(caplog):
    def broken(_):
        raise RuntimeError("permission denied for table research_access")

    with caplog.at_level("ERROR"):
        assert not AccessChecker(broken).is_valid(VALID)
    assert "research-access lookup failed" in caplog.text
    assert "permission denied" in caplog.text


def test_client_id_uses_the_proxy_address_only_on_the_public_deploy(monkeypatch):
    scope = {"client": ("10.0.0.1", 1), "headers": [(b"x-forwarded-for", b"9.9.9.9, 10.0.0.1")]}
    assert client_id(scope) == "10.0.0.1"
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    assert client_id(scope) == "9.9.9.9"
    assert client_id({**scope, "headers": [(b"x-real-ip", b"8.8.8.8")]}) == "8.8.8.8"


# ---- middleware ------------------------------------------------------------

def _app(lookup=None, limit=MAX_INVALID_PER_WINDOW):
    async def probe(request):
        return JSONResponse({"kozut": kozut_enabled(), "research": research_access_granted()},
                            headers={"cache-control": "public, max-age=60", "vary": "Origin"})

    checker = AccessChecker(lookup or (lambda h: h == hash_code(VALID)))
    app = Starlette(routes=[Route("/graphql", probe, methods=["GET", "POST", "OPTIONS"])])
    app.add_middleware(ResearchAccessMiddleware, checker=checker,
                       limiter=InvalidAttemptLimiter(limit=limit))
    return TestClient(app)


def test_absent_header_is_the_plain_public_answer():
    res = _app().get("/graphql")
    assert res.json() == {"kozut": False, "research": False}
    assert res.headers["vary"] == "Origin, X-Research-Access"
    assert res.headers["cache-control"] == "public, max-age=60"  # untouched


def test_valid_code_unlocks_and_is_never_shared_by_caches():
    res = _app().get("/graphql", headers={"X-Research-Access": VALID})
    assert res.json() == {"kozut": True, "research": True}
    assert res.headers["cache-control"] == "private, no-store"
    assert "X-Research-Access" in res.headers["vary"]


@pytest.mark.parametrize("code", ["nonsense", "x" * 32, REVOKED])
def test_invalid_or_revoked_code_gets_the_public_answer(code):
    # The lookup only knows active hashes: a revoked code is simply absent.
    res = _app().get("/graphql", headers={"X-Research-Access": code})
    assert res.status_code == 200
    assert res.json() == {"kozut": False, "research": False}
    assert res.headers["cache-control"] == "private, no-store"


def test_global_override_still_works_without_a_code(monkeypatch):
    monkeypatch.setattr(settings, "KOZUT_PUBLIC", True)
    assert _app().get("/graphql").json() == {"kozut": True, "research": False}


def test_repeated_invalid_codes_are_rate_limited():
    client = _app(limit=3)
    for _ in range(3):
        assert client.get("/graphql", headers={"X-Research-Access": "x" * 32}).status_code == 200
    blocked = client.get("/graphql", headers={"X-Research-Access": VALID})
    assert blocked.status_code == 429
    assert blocked.json()["errors"][0]["extensions"]["code"] == "RATE_LIMITED"
    assert "X-Research-Access" in blocked.headers["vary"] and blocked.headers["retry-after"]
    # Callers without a code are never limited.
    assert client.get("/graphql").json() == {"kozut": False, "research": False}


def test_preflight_is_not_validated():
    lookups = []
    res = _app(lookup=lambda h: lookups.append(h) or False).options(
        "/graphql", headers={"X-Research-Access": VALID})
    assert res.status_code != 429 and lookups == []


# ---- end to end: no leak without a code ------------------------------------

def test_route_quality_shows_kozut_only_with_a_valid_code(monkeypatch):
    from app.graphql import queries, resolver_helpers
    from app.graphql.context import AuthGraphQL
    from app.graphql.schema import read_schema
    from app.services import segment_read
    from test_segment_read import record

    class NoDb:
        def close(self):
            pass

    monkeypatch.setattr(queries, "get_db_session", lambda: NoDb())
    monkeypatch.setattr(resolver_helpers, "get_db_session", lambda: NoDb())
    model_rqi = SCALE.value_of("fair")
    seg = replace(record("1:0", 0, 150, model_rqi, float(model_rqi)),
                  kozut_rqi=SCALE.best, kozut_coverage=0.9, kozut_iri=1.1,
                  kozut_rut_mm=2.0, kozut_measured_on=dt.date(2026, 4, 22))
    monkeypatch.setattr(segment_read, "fetch_segments_near_path", lambda db, path, cfg=None: [seg])

    app = Starlette(routes=[Route("/graphql", AuthGraphQL(read_schema), methods=["POST"])])
    app.add_middleware(ResearchAccessMiddleware,
                       checker=AccessChecker(lambda h: h == hash_code(VALID)))
    client = TestClient(app)
    body = {"query": "query($p: [[Float!]!]!) { routeQuality(path: $p) { meanRqi "
                     "worstSegments { qualitySource rqi kozutIri kozutMeasuredOn } } }",
            "variables": {"p": [list(p) for p in seg.path]}}

    public = client.post("/graphql", json=body).json()["data"]["routeQuality"]
    research = client.post("/graphql", json=body, headers={"X-Research-Access": VALID}).json()
    research = research["data"]["routeQuality"]
    assert public["meanRqi"] == model_rqi
    assert all(w["qualitySource"] == "model" and w["kozutIri"] is None for w in public["worstSegments"])
    assert "1.1" not in str(public) and "2026-04-22" not in str(public)
    assert research["meanRqi"] == SCALE.best
    assert research["worstSegments"] == [{"qualitySource": "kozut", "rqi": SCALE.best,
                                          "kozutIri": 1.1, "kozutMeasuredOn": "2026-04-22"}]
    revoked = client.post("/graphql", json=body, headers={"X-Research-Access": REVOKED}).json()
    assert revoked["data"]["routeQuality"] == public


# ---- owner CLI + publish (sqlite stand-in) ---------------------------------

@pytest.fixture
def local_db(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'local.db'}")

    @event.listens_for(engine, "connect")
    def _now(dbapi_conn, _):
        dbapi_conn.create_function("now", 0, lambda: dt.datetime(2026, 12, 10, 12, 0).isoformat(" "))

    ResearchAccess.__table__.create(engine)
    yield engine
    engine.dispose()


def _load_script(name):
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"_{name}_under_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_cli_add_list_revoke_stores_only_the_hash(local_db, monkeypatch, capsys):
    cli = _load_script("research_access")
    from app.core import database

    monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=local_db))
    cli.main(["add", "Kovács Anna", "--base-url", "https://simaut.hu/"])
    out = capsys.readouterr().out
    link = next(line.strip() for line in out.splitlines() if "kutatas=" in line)
    assert link.startswith("https://simaut.hu/#kutatas=")
    code = link.split("kutatas=", 1)[1]
    with local_db.connect() as conn:
        (row,) = conn.execute(text("SELECT code_hash, label, revoked_at FROM research_access")).all()
    assert row.code_hash == hash_code(code) and row.label == "Kovács Anna" and row.revoked_at is None
    assert code not in str(row)

    with pytest.raises(SystemExit):
        cli.main(["add", "Kovács Anna"])  # one active code per name
    cli.main(["list"])
    listing = capsys.readouterr().out
    assert "Kovács Anna" in listing and "active" in listing and code not in listing

    cli.main(["revoke", "Kovács Anna"])
    assert "publish.py --access-only" in capsys.readouterr().out
    with local_db.connect() as conn:
        assert conn.execute(text("SELECT revoked_at FROM research_access")).scalar() is not None
    with pytest.raises(SystemExit):
        cli.main(["revoke", "Kovács Anna"])
    assert cli.invite_link("a-b_c", "https://x.hu/?lang=hu#old") == "https://x.hu/?lang=hu#kutatas=a-b_c"


def test_publish_ships_only_active_hashes_without_names(local_db, tmp_path, monkeypatch):
    publish = _load_script("publish")
    calls = []
    # sqlite has neither advisory locks nor pg_roles: record the order instead.
    monkeypatch.setattr(publish, "lock_target", lambda conn: calls.append("lock"))
    monkeypatch.setattr(publish, "check_reader_grants", lambda conn: calls.append("grants"))
    real_read = publish.read_access
    monkeypatch.setattr(publish, "read_access", lambda src: calls.append("read") or real_read(src))
    with local_db.begin() as conn:
        conn.execute(text("INSERT INTO research_access (code_hash, label, last_seen_at) "
                          "VALUES ('a' || hex(randomblob(31)), 'Anna', now())"))
        conn.execute(text("INSERT INTO research_access (code_hash, label, revoked_at) "
                          "VALUES ('b', 'Béla', now())"))
    rows = real_read(local_db)
    assert len(rows) == 1
    assert rows[0]["label"] is None and rows[0]["last_seen_at"] is None and rows[0]["revoked_at"] is None
    assert set(publish.ACCESS_PUBLISHED_COLUMNS) == {"id", "code_hash", "created_at"}

    target = tmp_path / "target.db"
    with pytest.raises(SystemExit, match="migration 0015"):
        publish.sync_access_only(f"sqlite:///{target}", local_db, dry_run=False)
    engine = create_engine(f"sqlite:///{target}")
    ResearchAccess.__table__.create(engine)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO research_access (code_hash, created_at) VALUES ('old', '2026-01-01')"))
    publish.sync_access_only(f"sqlite:///{target}", local_db, dry_run=True)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT code_hash FROM research_access")).scalars().all() == ["old"]
    calls.clear()
    publish.sync_access_only(f"sqlite:///{target}", local_db, dry_run=False)
    assert calls == ["lock", "read", "grants"]  # the source is read only under the lock
    with engine.connect() as conn:
        published = conn.execute(text("SELECT code_hash, label FROM research_access")).all()
    assert [(r.code_hash, r.label) for r in published] == [(rows[0]["code_hash"], None)]
    engine.dispose()


def test_access_sync_refuses_a_source_without_the_table(tmp_path):
    publish = _load_script("publish")
    empty = create_engine(f"sqlite:///{tmp_path / 'old_local.db'}")
    with pytest.raises(SystemExit, match="refusing to sync"):
        publish.read_access(empty)
    empty.dispose()


class _FakeConn:
    def __init__(self, roles):
        self.roles = roles  # role -> can select

    def execute(self, stmt, params):
        role = params["r"]
        if "pg_roles" in str(stmt):
            return _Scalar(1 if role in self.roles else None)
        return _Scalar(self.roles[role])


class _Scalar:
    def __init__(self, value):
        self.value = value

    def scalar(self):
        return self.value


def test_reader_grant_check_fails_loudly(monkeypatch):
    publish = _load_script("publish")
    monkeypatch.setenv("READONLY_DB_ROLES", "web_ro, reader2")
    publish.check_reader_grants(_FakeConn({"web_ro": True, "reader2": True}))
    with pytest.raises(SystemExit, match="'reader2' cannot SELECT research_access"):
        publish.check_reader_grants(_FakeConn({"web_ro": True, "reader2": False}))
    monkeypatch.delenv("READONLY_DB_ROLES")
    with pytest.raises(SystemExit, match="'web_ro' does not exist"):
        publish.check_reader_grants(_FakeConn({}))
