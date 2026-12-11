import json
from types import SimpleNamespace

import pytest

from app.core.auth import Identity, resolve_identity
from app.core.config import settings
from app.core.kozut_access import RESEARCH_STATE_KEY
from app.core.rqi_scale import SCALE
from app.graphql import kozut
from app.graphql.schema import read_schema, schema

_QUERY = """{
    kozutSegments(bbox: [19.0, 47.4, 19.2, 47.6], zoom: 15) {
        id roadNumber iri iriGrade rutMm measuredOn geojson
    }
}"""
_ADMIN = Identity(user_id="1", clerk_id="admin", email=None, role="admin")
_USER = Identity(user_id="2", clerk_id="user", email=None, role="user")
_GEOMETRY = {"type": "MultiLineString", "coordinates": [[[19.0, 47.5], [19.1, 47.5]]]}


@pytest.fixture(autouse=True)
def forbid_db(monkeypatch):
    def unexpected_db():
        pytest.fail("The query should not connect to a DB")

    monkeypatch.setattr(kozut, "get_db_session", unexpected_db)
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", False)


@pytest.mark.parametrize("identity", [None, _USER])
def test_kozut_requires_research_access(identity):
    result = schema.execute_sync(_QUERY, context_value={"identity": identity})
    assert result.errors[0].extensions["code"] == "FORBIDDEN"


@pytest.mark.parametrize("identity", [None, _USER, _ADMIN])
def test_public_deploy_serves_kozut_only_with_research_access(monkeypatch, identity):
    # Live: the admin flag comes from a verified token (AuthGraphQL puts it in
    # research_access); an identity alone is not enough.
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    low = _QUERY.replace("zoom: 15", "zoom: 12")
    denied = read_schema.execute_sync(low, context_value={"identity": identity})
    assert denied.errors[0].extensions["code"] == "FORBIDDEN"
    granted = read_schema.execute_sync(
        low, context_value={"identity": identity, RESEARCH_STATE_KEY: True})
    assert granted.errors is None and granted.data == {"kozutSegments": []}


def test_kozut_capability_for_admin_and_local_dev(monkeypatch):
    query = "{ me { canViewKozut } }"
    monkeypatch.setattr(settings, "AUTH_MODE", "disabled")
    local = resolve_identity(None)
    for identity, available in [(_ADMIN, True), (local, True), (_USER, False)]:
        result = schema.execute_sync(query, context_value={"identity": identity})
        assert result.errors is None
        assert result.data == {"me": {"canViewKozut": available}}
    monkeypatch.setattr(settings, "PUBLIC_READ_ONLY", True)
    result = read_schema.execute_sync(query, context_value={"identity": _ADMIN})
    assert result.data == {"me": {"canViewKozut": False}}
    result = read_schema.execute_sync(
        query, context_value={"identity": _ADMIN, RESEARCH_STATE_KEY: True})
    assert result.data == {"me": {"canViewKozut": True}}


def test_kozut_low_zoom_skips_db():
    result = schema.execute_sync(_QUERY.replace("zoom: 15", "zoom: 12"),
                                 context_value={"identity": _ADMIN})
    assert result.errors is None
    assert result.data == {"kozutSegments": []}


@pytest.mark.parametrize("bbox,zoom", [
    ("[19.0, 47.4, 19.2]", 15),
    ("[-180, -90, 180, 90]", 15),
    ("[19.0, 47.4, 19.2, 47.6]", 23),
])
def test_kozut_viewport_limits(bbox, zoom):
    result = schema.execute_sync(
        f"{{ kozutSegments(bbox: {bbox}, zoom: {zoom}) {{ id }} }}",
        context_value={"identity": _ADMIN},
    )
    assert result.errors[0].extensions["code"] == "BAD_USER_INPUT"


def test_kozut_alias_limit():
    field = "kozutSegments(bbox: [19.0, 47.4, 19.2, 47.6], zoom: 15) { id }"
    result = schema.execute_sync(
        f"{{ a: {field} b: {field} c: {field} }}",
        context_value={"identity": _ADMIN},
    )
    assert result.errors[0].extensions["code"] == "BAD_USER_INPUT"


@pytest.mark.parametrize("iri,key", [
    (0, "excellent"), (1.5, "excellent"), (1.5001, "good"), (2.5, "good"),
    (2.5001, "fair"), (4, "fair"), (4.0001, "poor"), (6, "poor"), (6.0001, "very_poor"),
    (-1, None), (None, None), (float("nan"), None),
])
def test_iri_uses_canonical_palette(iri, key):
    level = kozut.iri_level(iri)
    if key is None:
        assert level is None
    else:
        assert level.key == key
        assert level.color == SCALE.level(SCALE.value_of(key)).color


def test_kozut_reads_simplified_viewport_and_maps_measurements(monkeypatch):
    rows = [
        SimpleNamespace(section="Regio1:7", road_number="M0", iri=1.5, rut_m=0.00956,
                        measured="20241110", geojson=json.dumps(_GEOMETRY)),
        SimpleNamespace(section="Regio2:7", road_number="12", iri=-1, rut_m=-0.001,
                        measured="20231110", geojson=json.dumps(_GEOMETRY)),
    ]

    class FakeSession:
        closed = False

        def execute(self, stmt, params):
            assert "FROM kozut.layer" in str(stmt)
            assert "geom && ST_MakeEnvelope" in str(stmt)
            assert "ST_Simplify(geom, :tol, true)" in str(stmt)
            assert params == {
                "west": 19.0, "south": 47.4, "east": 19.2, "north": 47.6,
                "tol": kozut.simplify_tolerance_deg(15), "limit": 5000,
            }
            return SimpleNamespace(fetchall=lambda: rows)

        def close(self):
            self.closed = True

    db = FakeSession()
    monkeypatch.setattr(kozut, "get_db_session", lambda: db)
    result = schema.execute_sync(_QUERY, context_value={"identity": _ADMIN})
    assert db.closed
    assert result.errors is None
    assert result.data == {"kozutSegments": [
        {
            "id": "Regio1:7", "roadNumber": "M0", "iri": 1.5,
            "iriGrade": SCALE.value_of("excellent"), "rutMm": pytest.approx(9.56),
            "measuredOn": "2024-11-10", "geojson": _GEOMETRY,
        },
        {
            "id": "Regio2:7", "roadNumber": "12", "iri": None, "iriGrade": None,
            "rutMm": None, "measuredOn": "2023-11-10", "geojson": _GEOMETRY,
        },
    ]}
