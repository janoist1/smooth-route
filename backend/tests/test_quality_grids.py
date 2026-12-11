"""Zoomed-out grids from road data: the Közút IRI grid and the effective grid."""
from types import SimpleNamespace

import pytest

from app.core.auth import Identity
from app.core.config import settings
from app.core.rqi_scale import SCALE
from app.graphql import kozut, queries
from app.graphql.schema import read_schema, schema
from app.services import quality_grids
from app.services.map_aggregation import grid_cell_size_for_zoom

_ADMIN = Identity(user_id="1", clerk_id="admin", email=None, role="admin")
_BBOX = "[18.9, 47.3, 19.6, 47.7]"


class FakeDb:
    def __init__(self, rows=()):
        self.rows, self.calls, self.closed = list(rows), [], False

    def execute(self, stmt, params=None):
        self.calls.append((str(stmt), params))
        return SimpleNamespace(fetchall=lambda: self.rows)

    def close(self):
        self.closed = True


@pytest.fixture(autouse=True)
def full_backend(monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", False)
    monkeypatch.setattr(settings, "KOZUT_PUBLIC", False)


def test_coarser_cells_are_exact_unions_of_base_cells():
    base = quality_grids.kozut_base_cell()
    for zoom in range(0, quality_grids.KOZUT_CELL_BASE_ZOOM + 1):
        factor = quality_grids.kozut_grid_factor(zoom)
        assert grid_cell_size_for_zoom(zoom) == pytest.approx(base * factor)
    assert quality_grids.kozut_grid_factor(quality_grids.KOZUT_CELL_BASE_ZOOM) == 1


def test_kozut_grid_regroups_base_cells_within_the_bbox():
    db = FakeDb([SimpleNamespace(ci=30, cj=12, iri=2.5)])
    (cell,) = quality_grids.kozut_grid(db, 10, (19.0, 47.4, 19.2, 47.6))
    size = grid_cell_size_for_zoom(10)
    assert cell == (pytest.approx(30 * size), pytest.approx(12 * size), 2.5)
    sql, params = db.calls[-1]
    assert "kozut.meres_cells" in sql and params["factor"] == 4
    base = quality_grids.kozut_base_cell()
    assert params["i0"] <= 47.4 / base <= params["i1"] and params["j0"] <= 19.0 / base <= params["j1"]
    assert db.calls[0][0] == "SET LOCAL jit = off"


def test_kozut_grid_resolver_grades_cells(monkeypatch):
    size = grid_cell_size_for_zoom(9)
    db = FakeDb()
    monkeypatch.setattr(kozut, "get_db_session", lambda: db)
    monkeypatch.setattr(quality_grids, "kozut_grid", lambda _db, zoom, box: [(47.5, 19.1, 1.0), (47.6, 19.2, 9.0)])
    result = schema.execute_sync(f"{{ kozutGrid(bbox: {_BBOX}, zoom: 9) }}", context_value={"identity": _ADMIN})
    assert result.errors is None
    grid = result.data["kozutGrid"]
    assert grid["cell"] == size
    assert grid["cells"] == [[47.5, 19.1, kozut.iri_level(1.0).value, 1.0],
                             [47.6, 19.2, kozut.iri_level(9.0).value, 9.0]]
    assert grid["cells"][0][2] == SCALE.best and grid["cells"][1][2] == SCALE.worst
    assert db.closed


def test_kozut_grid_is_empty_at_segment_zoom_and_research_only(monkeypatch):
    monkeypatch.setattr(kozut, "get_db_session", lambda: pytest.fail("no DB at segment zoom"))
    result = schema.execute_sync("{ kozutGrid(bbox: [19.0, 47.45, 19.1, 47.5], zoom: 13) }",
                                 context_value={"identity": _ADMIN})
    assert result.data["kozutGrid"]["cells"] == []
    denied = schema.execute_sync(f"{{ kozutGrid(bbox: {_BBOX}, zoom: 9) }}", context_value={"identity": None})
    assert denied.errors[0].extensions["code"] == "FORBIDDEN"
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    # Public deploy: an identity alone is not enough, research access is.
    denied = read_schema.execute_sync(f"{{ kozutGrid(bbox: {_BBOX}, zoom: 9) }}", context_value={"identity": _ADMIN})
    assert denied.errors[0].extensions["code"] == "FORBIDDEN"
    served = read_schema.execute_sync("{ kozutGrid(bbox: [19.0, 47.45, 19.1, 47.5], zoom: 13) }",
                                      context_value={"identity": None, "research_access": True})
    assert served.errors is None and served.data["kozutGrid"]["cells"] == []


def test_kozut_grid_respects_viewport_limits():
    result = schema.execute_sync("{ kozutGrid(bbox: [-180, -90, 180, 90], zoom: 12) }",
                                 context_value={"identity": _ADMIN})
    assert result.errors[0].extensions["code"] == "BAD_USER_INPUT"


def test_effective_grid_uses_the_segment_rule_and_samples_by_cell():
    db = FakeDb([SimpleNamespace(ci=10, cj=20, avg_rqi=4.25, kozut=True)])
    cell = grid_cell_size_for_zoom(8)
    (row,), kozut_used = quality_grids.effective_grid(db, cell, (19.0, 47.4, 19.2, 47.6))
    assert kozut_used
    assert row == (pytest.approx(10 * cell), pytest.approx(20 * cell), 4.25)
    sql, params = db.calls[-1]
    assert "FROM road_segments s" in sql and "s.kozut_coverage >= :min_coverage" in sql
    assert "ST_MakeEnvelope" in sql and params["min_coverage"] == 0.5
    assert params["step"] == pytest.approx(cell * 111_000 / 2)
    assert quality_grids.sample_step_m(grid_cell_size_for_zoom(16)) == 50.0


@pytest.mark.parametrize("enabled", [False, True])
def test_public_grid_switches_to_effective_quality_only_with_the_flag(monkeypatch, enabled):
    monkeypatch.setattr(settings, "KOZUT_PUBLIC", enabled)
    db = FakeDb([SimpleNamespace(sw_lat=47.5, sw_lng=19.0, avg_rqi=3.0)])
    monkeypatch.setattr(queries, "get_db_session", lambda: db)
    monkeypatch.setattr(quality_grids, "effective_grid", lambda _db, cell, box: ([(47.25, 19.5, 4.333)], True))
    grid = queries.Query().road_quality_grid(zoom=9, bbox=[18.9, 47.3, 19.6, 47.7])
    if enabled:
        assert grid["cells"] == [[47.25, 19.5, 4.33]] and grid["kozut"] is True
        assert db.calls == []
    else:
        assert grid["cells"] == [[47.5, 19.0, 3.0]] and "kozut" not in grid
        assert "FROM street_view_images" in db.calls[0][0]
