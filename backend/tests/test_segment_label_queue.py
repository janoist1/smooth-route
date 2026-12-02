"""Segment quick-rate reads the map's frame set; no DB or network needed."""
from types import SimpleNamespace

import pytest

from app.core.auth import Identity
from app.core.rqi_scale import SCALE
from app.services import label_queue as lq
from app.services import label_queue_store as store
from app.services import segment_read
from geo_helpers import at


def test_segment_order_keeps_dense_frames_and_labels_then_uncertainty():
    cuts = lq.DEFAULT_CUT_POINTS
    lat, lon = at(0, 0)
    frames = [lq.Frame(id=i, lat=lat, lon=lon, pano_id="same", score=score)
              for i, score in [(1, cuts[0]), (2, cuts[0] - 0.1),
                               (3, cuts[1]), (4, None), (5, cuts[0] - 0.1)]]
    result = lq.build_segment_queue(frames, {1}, 20, cuts)
    assert [it.frame.id for it in result.items] == [3, 2, 5, 4, 1]
    assert [it.reason for it in result.items] == ["segment"] * 4 + ["recheck_segment"]
    # Exact exclusions never remove neighbours or another frame of a panorama.
    assert [it.frame.id for it in lq.build_segment_queue(
        frames, {1}, 20, cuts, [3]).items] == [2, 5, 4, 1]
    assert lq.build_segment_queue(frames, {1}, -1, cuts).items == []
    assert lq.build_segment_queue(frames, {1}, 1, cuts).eligible == len(frames)
    assert lq.build_segment_queue(list(reversed(frames)), {1}, 20, cuts) == result


@pytest.fixture
def segment_store(monkeypatch):
    """SQL-shaped fixture exercising the real map loader and matching function."""
    target_id = "57403752:2"
    target = segment_read.SegmentRecord(
        id=target_id, path=[at(0, 0), at(200, 0)], rqi=SCALE.best, score=SCALE.best,
        p_bad=0.0, confidence=1.0, confidence_level="high", confidence_reason=None,
        n_images=24, length_m=200, road_name="Károly körút", highway="primary",
        capture_date_min=None, capture_date_max=None,
    )
    # Parallel, crossing, following and unmeasured rivals must participate.
    from dataclasses import replace

    segments = [target,
                replace(target, id="parallel:0", path=[at(0, 10), at(200, 10)]),
                replace(target, id="crossing:0", path=[at(100, -100), at(100, 100)]),
                replace(target, id="57403752:3", path=[at(200, 0), at(400, 0)]),
                replace(target, id="empty:0", path=[at(0, -10), at(200, -10)],
                        n_images=0, score=None, rqi=None)]
    specs = [(1, 50, 0, 90, True, True), (2, 55, 0, 270, True, True),
             (3, 80, 10, 90, True, True), (4, 100, 0, 0, True, True),
             (5, 200, 0, 90, True, True), (6, 90, -10, 90, True, True),
             (7, 75, 0, 90, False, True), (8, 85, 0, 90, True, False),
             (9, 95, 0, 90, True, True)]
    rows = [SimpleNamespace(
        id=i, latitude=at(x, y)[0], longitude=at(x, y)[1], heading=h,
        dino_rqi_score=SCALE.best if scored else None, capture_date=None,
        dino_score=SCALE.from_severity(lq.DEFAULT_CUT_POINTS[0]) if scored else None,
        dino_p_bad=0.0, usable=usable,
    ) for i, x, y, h, usable, scored in specs]

    class DB:
        def execute(self, query, params=None):
            sql = str(query)
            if "ST_XMin" in sql:
                row = SimpleNamespace(west=at(0, 0)[1], south=at(0, 0)[0],
                                      east=at(200, 0)[1], north=at(200, 0)[0])
                return SimpleNamespace(first=lambda: row if params["id"] == target_id else None)
            if "SELECT road_name" in sql:
                return SimpleNamespace(first=lambda: ("Károly körút",) if params["id"] == target_id else None)
            if "FROM training_data" in sql:
                return [("f1.jpg",)]
            assert "FROM street_view_images" in sql
            return SimpleNamespace(fetchall=lambda: rows)

        def close(self):
            pass

    monkeypatch.setattr(segment_read, "fetch_segments_in_boxes", lambda *args: segments)
    monkeypatch.setattr(store, "_frame_rows", lambda db: [
        (r.id, f"images/f{r.id}.jpg", r.latitude, r.longitude, r.heading, 0, "same", None,
         SCALE.to_severity(r.dino_score) if r.dino_score is not None else None, 0.0)
        for r in rows])
    # Frame 9 matches the segment but is absent on disk.
    monkeypatch.setattr(store, "image_files", lambda: {f"f{i}.jpg" for i in range(1, 9)})
    monkeypatch.setattr(store, "load_score_cache", lambda: {})
    monkeypatch.setattr(store, "cut_points", lambda: lq.DEFAULT_CUT_POINTS)
    return DB(), target_id


def test_segment_store_uses_map_matching_and_usability(segment_store):
    db, segment_id = segment_store
    assert segment_read.frame_ids_on_segment(db, segment_id) == [1, 2, 9]
    result, info, _, name, count = store.build_segment(db, segment_id, 20)
    assert [it.frame.id for it in result.items] == [2, 1]
    assert set(info) == {1, 2}
    assert name == "Károly körút" and count == 2
    result, _, _, _, count = store.build_segment(db, segment_id, 1, [2])
    assert [it.frame.id for it in result.items] == [1]
    assert count == 2
    assert store.build_segment(db, "missing", 20)[0].items == []
    assert store.build_segment(db, "missing", 20)[4] == 0


def test_segment_graphql_wiring_overrides_strategy(segment_store, monkeypatch):
    from app.graphql import label_queue as graphql_queue
    from app.graphql.schema import schema

    db, segment_id = segment_store
    monkeypatch.setattr(graphql_queue, "get_db_session", lambda: db)
    monkeypatch.setattr(store, "label_counts", lambda db: (10, 0))
    monkeypatch.setattr(store, "recheck_consistency", lambda db: {"n": 0, "same": None, "within_one": None})
    monkeypatch.setattr(store, "sprint_count", lambda db: 0)
    for strategy in graphql_queue.LabelQueueStrategy:
        result = schema.execute_sync(
            '''query($segment: ID!, $strategy: LabelQueueStrategy!) {
              labelQueue(segmentId: $segment, strategy: $strategy, excludeIds: [2]) {
                segment { id roadName totalFrames }
                items { id reason } stats { eligible }
              }
            }''', variable_values={"segment": segment_id, "strategy": strategy.name},
            context_value={"identity": Identity(user_id="owner", clerk_id="owner", email=None, role="admin")})
        assert not result.errors
        assert result.data["labelQueue"] == {
            "segment": {"id": segment_id, "roadName": "Károly körút", "totalFrames": 2},
            "items": [{"id": 1, "reason": "recheck_segment"}], "stats": {"eligible": 1},
        }
