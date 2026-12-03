"""Suspect selection, contract and permissions without PostGIS or inference."""
from types import SimpleNamespace

import pytest
from sqlalchemy.dialects import postgresql

from app.core.auth import Identity
from app.core.rqi_scale import SCALE
from app.services import suspect_segments as service
from app.services.label_queue import DUP_RADIUS_M


def row(sid="1:0", **changes):
    return dict(id=sid, road_name="Károly körút", highway="primary", length_m=150.0,
                n_images=5, rqi=SCALE.value_of("fair"), score=SCALE.from_severity(2.6),
                longitude=19.05, latitude=47.5) | changes


class FakeDB:
    def __init__(self, rows):
        self.rows = rows
        self.queries = []
        self.closed = False

    def execute(self, query):
        self.queries.append(query)
        return SimpleNamespace(mappings=lambda: self.rows)

    def close(self):
        self.closed = True


def test_one_query_filters_unchecked_supported_main_roads_with_enough_bad_frames():
    db = FakeDB([row()])
    assert len(service.fetch_suspect_segments(db).items) == 1
    assert len(db.queries) == 1
    sql = str(db.queries[0].compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert "road_segments.human_checked IS false" in sql
    assert "road_segments.n_images >= 5" in sql
    op = ">=" if SCALE.lower_is_better else "<="
    assert f"road_segments.rqi {op} {SCALE.value_of('fair')}" in sql
    assert "road_segments.highway IN ('trunk', 'primary', 'secondary', 'tertiary', 'motorway')" in sql
    assert "ST_X(ST_Centroid(road_segments.geom))" in sql
    assert "ST_Y(ST_Centroid(road_segments.geom))" in sql
    # LIMIT belongs after the global ordering and full area totals.
    assert "LIMIT" not in sql


def test_filter_follows_the_scale_direction(monkeypatch):
    mirrored = SCALE.mirrored()
    monkeypatch.setattr(service, "SCALE", mirrored)
    db = FakeDB([])
    service.fetch_suspect_segments(db)
    sql = str(db.queries[0].compile(compile_kwargs={"literal_binds": True}))
    op = ">=" if mirrored.lower_is_better else "<="
    assert f"road_segments.rqi {op} {mirrored.value_of('fair')}" in sql


def test_area_highway_name_id_order_and_name_normalization():
    rows = [row("other", highway="trunk", longitude=18.0),
            row("motorway", highway="motorway"), row("tertiary", highway="tertiary"),
            row("secondary", highway="secondary"), row("z", road_name="Z út"),
            row("a2", road_name=" A út "), row("a1", road_name="A út"),
            row("empty", road_name="  "), row("null", road_name=None),
            row("trunk", highway="trunk")]
    result = service.organize_segments(rows)
    assert [s.id for s in result.items] == [
        "trunk", "empty", "null", "a1", "a2", "z", "secondary", "tertiary", "motorway", "other"]
    assert result.items[1].road_name == result.items[2].road_name == ""
    assert result.items[3].road_name == result.items[4].road_name == "A út"
    assert [(t.area, t.count, t.estimated_frames) for t in result.totals] == [
        ("budapest", 9, 36), ("other", 1, 4)]


@pytest.mark.parametrize("lon,lat,area", [
    (18.92, 47.35, "budapest"), (19.34, 47.62, "budapest"),
    (18.9199, 47.5, "other"), (19.3401, 47.5, "other"),
    (19.05, 47.3499, "other"), (19.05, 47.6201, "other"),
])
def test_inclusive_centroid_bbox(lon, lat, area):
    assert service.organize_segments([row(longitude=lon, latitude=lat)]).items[0].area == area


@pytest.mark.parametrize("multiples,frames", [(0, 1), (0.5, 1), (1, 2), (1.5, 3), (3, 4), (4.5, 5)])
def test_frame_estimate_uses_queue_spacing_and_python_round(multiples, frames):
    result = service.organize_segments([row(length_m=DUP_RADIUS_M * multiples)])
    assert result.items[0].estimated_frames == frames
    assert result.totals[0].estimated_frames == frames


def test_area_filter_and_limit_preserve_full_totals():
    rows = [row("bp"), row("other", longitude=18)]
    result = service.organize_segments(rows, "other", 1)
    assert [s.id for s in result.items] == ["other"]
    assert [t.count for t in result.totals] == [1, 1]
    for limit in (0, -1):
        result = service.organize_segments(rows, limit=limit)
        assert result.items == [] and [t.count for t in result.totals] == [1, 1]
    assert len(service.organize_segments([row(str(i)) for i in range(1001)], limit=9999).items) == service.MAX_LIMIT
    assert [t.count for t in service.organize_segments([]).totals] == [0, 0]


QUERY = """query($area: SuspectArea, $limit: Int = 300) {
  suspectSegments(area: $area, limit: $limit) {
    items { id roadName highway lengthM nImages rqi score area estimatedFrames }
    totals { area count estimatedFrames }
  }
}"""


def test_graphql_admin_contract_and_session_closure(monkeypatch):
    from app.graphql import suspect_segments as graphql
    from app.graphql.schema import schema

    db = FakeDB([row("bp"), row("other", longitude=18, score=None)])
    monkeypatch.setattr(graphql, "get_db_session", lambda: db)
    result = schema.execute_sync(QUERY, variable_values={"area": "OTHER", "limit": 1}, context_value={
        "identity": Identity(user_id="owner", clerk_id="owner", email=None, role="admin")})
    assert result.errors is None
    assert result.data["suspectSegments"] == {
        "items": [dict(id="other", roadName="Károly körút", highway="primary", lengthM=150.0,
                       nImages=5, rqi=SCALE.value_of("fair"), score=None, area="OTHER", estimatedFrames=4)],
        "totals": [dict(area="BUDAPEST", count=1, estimatedFrames=4),
                   dict(area="OTHER", count=1, estimatedFrames=4)]}
    assert db.closed and len(db.queries) == 1


@pytest.mark.parametrize("role", [None, "user"])
def test_non_admin_cannot_read_or_open_a_session(monkeypatch, role):
    from app.graphql import suspect_segments as graphql
    from app.graphql.schema import schema

    def forbidden():
        pytest.fail("Unauthorised resolver opened a database session")

    monkeypatch.setattr(graphql, "get_db_session", forbidden)
    identity = Identity(user_id="user", clerk_id="user", email=None, role=role) if role else None
    result = schema.execute_sync(QUERY, context_value={"identity": identity})
    assert result.data is None
    assert result.errors and result.errors[0].extensions["code"] == "FORBIDDEN"


def test_public_schema_omits_suspect_segments():
    from app.graphql.schema import read_schema

    assert "suspectSegments" not in {f.graphql_name or f.name for f in read_schema.get_type_by_name("Query").fields}
