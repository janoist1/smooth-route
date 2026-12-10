"""publish.py helpers: no DB needed (Alembic scripts are read from disk)."""
import importlib.util
from pathlib import Path

import pytest

PUBLISH_PATH = Path(__file__).resolve().parents[1] / "scripts" / "publish.py"


def _load():
    spec = importlib.util.spec_from_file_location("publish_under_test", PUBLISH_PATH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def publish():
    return _load()


def test_replace_never_truncates(publish):
    # TRUNCATE takes ACCESS EXCLUSIVE until commit: the live site would hang.
    stmts = publish.replace_statements()
    assert stmts == ["DELETE FROM street_view_images", "DELETE FROM road_segments"]
    assert not any("TRUNCATE" in s.upper() for s in stmts)


def test_alembic_url_escapes_percent(publish):
    from app.core.migrations import alembic_config

    url = "postgresql://u:p%40ss@host/db?sslmode=require"
    cfg = alembic_config()
    cfg.set_main_option("sqlalchemy.url", publish.alembic_url(url))
    assert cfg.get_main_option("sqlalchemy.url") == url


def test_pending_revisions_from_round1(publish):
    from app.core.migrations import alembic_config

    cfg = alembic_config()
    head = publish.pending_revisions(cfg, None)
    assert head[0] == "0001"
    # Round 1 on Neon stopped at 0003 (pano_id); the release applies the rest.
    pending = publish.pending_revisions(cfg, "0003")
    assert pending[:3] == ["0004", "0005", "0006"]
    assert pending == head[3:]
    assert publish.pending_revisions(cfg, head[-1]) == []


def test_pending_revisions_unknown_target(publish):
    from app.core.migrations import alembic_config

    with pytest.raises(SystemExit, match="unknown revision"):
        publish.pending_revisions(alembic_config(), "9999")


# --- smoke_public_api.py (stdlib; pure helpers only) -------------------------


def _load_smoke():
    path = PUBLISH_PATH.parent / "smoke_public_api.py"
    spec = importlib.util.spec_from_file_location("smoke_under_test", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_smoke_scale_direction():
    smoke = _load_smoke()
    good = [{"rqi": 5, "pBad": 0.05}, {"rqi": 4, "pBad": 0.1}, {"rqi": 1, "pBad": 0.9}]
    flipped = [{**s, "rqi": 6 - s["rqi"]} for s in good]
    assert smoke.scale_direction(good) == "higher_is_better"
    assert smoke.scale_direction(flipped) == "lower_is_better"
    assert smoke.scale_direction([{"rqi": 3, "pBad": 0.4}]).startswith("unknown")


def test_smoke_key_pattern():
    smoke = _load_smoke()
    assert smoke.KEY_PATTERN.search('{"u": "https://x/y?key=' + "A" * 30 + '"}')
    assert smoke.KEY_PATTERN.search("AIza" + "b" * 35)
    assert not smoke.KEY_PATTERN.search('{"streetViewUrl": "https://www.google.com/maps/@?api=1"}')


def test_smoke_unreachable_is_a_failure(monkeypatch):
    module = _load_smoke()

    def unreachable(*args, **kwargs):
        raise module.urllib.error.URLError("connection refused")

    monkeypatch.setattr(module.urllib.request, "urlopen", unreachable)
    smoke = module.Smoke("https://example.invalid", None, timeout=1)
    status, headers, text = smoke.request("GET", "/health")
    assert (status, headers, text) == (0, {}, "")
    assert smoke.failures


# --- app engine ---------------------------------------------------------------


def test_app_engine_pings_pooled_connections():
    # Neon closes connections when an idle compute suspends; a stale pooled
    # connection must be replaced, not handed to the next request.
    from app.core.database import engine

    assert engine.pool._pre_ping is True


def test_publish_keeps_bounded_unmeasured_rivals_for_public_route_quality(publish, monkeypatch):
    from types import SimpleNamespace
    from app.core.rqi_scale import SCALE

    columns = publish.SEGMENT_COLUMNS
    measured = {c: None for c in columns}
    measured.update(id="1:0", n_images=1, score=float(SCALE.best), rqi=SCALE.best)
    unmeasured = {c: None for c in columns}
    unmeasured.update(id="2:0", n_images=0)
    payload = [measured, unmeasured]
    statements = []

    class FakeSession:
        def __init__(self, engine):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute(self, statement):
            statements.append(statement)
            return SimpleNamespace(all=lambda: [tuple(r[c] for c in columns) for r in payload])

    monkeypatch.setattr(publish, "inspect", lambda _: SimpleNamespace(has_table=lambda _: True))
    monkeypatch.setattr(publish, "Session", FakeSession)
    assert publish.read_segments(object()) == payload
    assert statements[0].whereclause is None  # null-score rivals must reach the public matcher


def test_publish_includes_human_override_and_model_backup_columns(publish):
    assert {"human_checked", "n_human_labels", "model_score", "model_rqi"} <= set(publish.SEGMENT_COLUMNS)


def test_publish_includes_only_derived_kozut_measurements(publish):
    assert {name for name in publish.SEGMENT_COLUMNS if name.startswith("kozut_")} == {
        "kozut_iri", "kozut_rut_mm", "kozut_rqi", "kozut_measured_on", "kozut_coverage",
    }
    assert publish.REPLACED_TABLES == ("street_view_images", "road_segments")


def test_publish_withholds_kozut_columns_without_opt_in(publish, monkeypatch):
    segment = {"id": "1:0", "n_images": 0, "rqi": None, "kozut_iri": 1.2, "kozut_rut_mm": 3.0,
               "kozut_rqi": 5, "kozut_measured_on": None, "kozut_coverage": 0.9}
    monkeypatch.delenv("PUBLISH_KOZUT", raising=False)
    assert not publish.kozut_opt_in(False)
    (withheld,) = publish.withhold_kozut([segment], publish.kozut_opt_in(False))
    assert all(withheld[c] is None for c in publish.KOZUT_COLUMNS)
    assert withheld["id"] == "1:0" and segment["kozut_iri"] == 1.2  # source untouched
    assert set(publish.KOZUT_COLUMNS) == {c for c in segment if c.startswith("kozut_")}


@pytest.mark.parametrize("flag, env", [(True, None), (False, "1")])
def test_publish_keeps_kozut_columns_with_explicit_opt_in(publish, monkeypatch, flag, env):
    if env is None:
        monkeypatch.delenv("PUBLISH_KOZUT", raising=False)
    else:
        monkeypatch.setenv("PUBLISH_KOZUT", env)
    segment = {"id": "1:0", "kozut_iri": 1.2, "kozut_rqi": 5}
    assert publish.kozut_opt_in(flag)
    assert publish.withhold_kozut([segment], True) == [segment]
