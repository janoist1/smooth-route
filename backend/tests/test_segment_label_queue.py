import contextlib
"""Segment quick-rate reads the map's frame set; no DB or network needed."""
from types import SimpleNamespace

import pytest

from app.core.auth import Identity
from app.core.rqi_scale import SCALE
from app.services import label_queue as lq
from app.services import label_queue_store as store
from app.services import segment_read
from geo_helpers import at


def test_segment_sample_is_spatial_and_keeps_segment_order():
    cuts = lq.DEFAULT_CUT_POINTS
    frames = [lq.Frame(id=100-i, lat=at(x, 0)[0], lon=at(x, 0)[1],
                       pano_id="same", score=cuts[0]) for i, x in enumerate(range(0, 200, 8))]
    result = lq.build_segment_queue(frames, set(), 20, cuts)
    assert [it.frame.id for it in result.items] == [100, 93, 86, 79]
    assert result.eligible == 4
    assert lq.build_segment_queue(frames, set(), 1, cuts).eligible == 4
    assert lq.build_segment_queue(frames, set(), -1, cuts).items == []
    # The label in the middle reserves both directions before selection starts.
    result = lq.build_segment_queue(frames, {88}, 20, cuts)
    assert [it.frame.id for it in result.items] == [100, 81]
    assert all(it.reason == "segment" for it in result.items)
    # A held/skipped frame also covers its neighbourhood across page refills.
    result = lq.build_segment_queue(frames, set(), 20, cuts, [100, 93])
    assert [it.frame.id for it in result.items] == [86, 79]


def test_dense_segment_queue_keeps_every_frame_in_segment_order():
    cuts = lq.DEFAULT_CUT_POINTS
    frames = [lq.Frame(id=i, lat=at(0, 0)[0], lon=at(0, 0)[1], score=cuts[0])
              for i in [3, 1, 2]]
    result = lq.build_segment_queue(frames, {1}, 20, cuts, dense=True)
    assert [it.frame.id for it in result.items] == [3, 1, 2]
    assert [it.reason for it in result.items] == ["segment", "recheck_segment", "segment"]
    assert [it.frame.id for it in lq.build_segment_queue(
        frames, {1}, 20, cuts, [3], dense=True).items] == [1, 2]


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
        updates = []
        frame_rows = rows
        flushed = False

        def begin_nested(self):
            return contextlib.nullcontext()

        def flush(self):
            self.flushed = True

        def execute(self, query, params=None):
            sql = str(query)
            if "pg_advisory_xact_lock" in sql:
                return None
            if "SELECT latitude, longitude, heading" in sql:
                assert self.flushed
                r = rows[0]
                return SimpleNamespace(fetchall=lambda: [(r.latitude, r.longitude, r.heading)])
            if "UPDATE road_segments" in sql:
                self.updates.append(params)
                return None
            if "ST_DumpPoints" in sql:
                return SimpleNamespace(one=lambda: at(100, 0))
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
    result, info, _, name, count, sampled = store.build_segment(db, segment_id, 20)
    assert result.items == []
    assert sampled == 0
    assert set(info) == {1, 2}
    assert name == "Károly körút" and count == 2
    result, _, _, _, count, sampled = store.build_segment(db, segment_id, 1, [2], dense=True)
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
                segment { id roadName totalFrames sampledFrames spacingM }
                items { id reason } stats { eligible }
              }
            }''', variable_values={"segment": segment_id, "strategy": strategy.name},
            context_value={"identity": Identity(user_id="owner", clerk_id="owner", email=None, role="admin")})
        assert not result.errors
        assert result.data["labelQueue"] == {
            "segment": {"id": segment_id, "roadName": "Károly körút", "totalFrames": 2,
                        "sampledFrames": 0, "spacingM": lq.DUP_RADIUS_M},
            "items": [], "stats": {"eligible": 0},
        }


def test_graphql_dense_argument_keeps_rechecking_available(segment_store, monkeypatch):
    from app.graphql import label_queue as graphql_queue
    from app.graphql.schema import schema

    db, segment_id = segment_store
    monkeypatch.setattr(graphql_queue, "get_db_session", lambda: db)
    monkeypatch.setattr(store, "label_counts", lambda db: (10, 0))
    monkeypatch.setattr(store, "recheck_consistency", lambda db: {"n": 0, "same": None, "within_one": None})
    monkeypatch.setattr(store, "sprint_count", lambda db: 0)
    result = schema.execute_sync(
        "query($id: ID!) { labelQueue(segmentId: $id, dense: true) { "
        "items { id reason } segment { totalFrames sampledFrames spacingM } } }",
        variable_values={"id": segment_id},
        context_value={"identity": Identity(user_id="owner", clerk_id="owner", email=None, role="admin")})
    assert not result.errors
    assert result.data["labelQueue"] == {
        "items": [{"id": 1, "reason": "recheck_segment"}, {"id": 2, "reason": "segment"}],
        "segment": {"totalFrames": 2, "sampledFrames": 2, "spacingM": 0.0}}


def test_label_refresh_uses_exact_segment_frames_and_undo_restores_model(segment_store, monkeypatch):
    from app.services import road_segments

    db, sid = segment_store
    monkeypatch.setattr(road_segments, "load_labelled_points", lambda db: [])
    db.frame_rows[0].manual_rqi = float(SCALE.best)
    # A label on a parallel road must never influence the selected segment.
    db.frame_rows[2].manual_rqi = float(SCALE.worst)
    assert road_segments.refresh_segments_for_labels(db, ["f1.jpg"]) == [sid]
    saved = db.updates[-1]
    assert saved["id"] == sid
    assert saved["n_images"] == 3  # also includes the usable frame missing on disk
    assert saved["n_human_labels"] == 1 and saved["human_checked"]
    assert saved["rqi"] == SCALE.best and saved["confidence"] == 1.0
    assert saved["p_bad"] is None and not saved["unlabelled_area"]
    db.frame_rows[0].manual_rqi = None
    assert road_segments.refresh_segments_for_labels(db, ["f1.jpg"]) == [sid]
    undone = db.updates[-1]
    assert undone["n_human_labels"] == 0 and not undone["human_checked"]
    assert undone["rqi"] == undone["model_rqi"]
    assert undone["p_bad"] == 0.0


def test_labelled_frame_missing_on_disk_still_covers_its_area(segment_store, monkeypatch):
    db, sid = segment_store
    monkeypatch.setattr(store, "image_files", lambda: {"f2.jpg"})
    result, info, _, _, count, sample = store.build_segment(db, sid, 20)
    assert count == 1 and sample == 0 and result.items == []
    assert set(info) == {2}


def test_label_refresh_failure_keeps_the_label(segment_store, monkeypatch):
    """A failing segment refresh is logged and must not roll back the label."""
    from app.services import road_segments

    db, _sid = segment_store

    def boom(db, names):
        raise RuntimeError("refresh broke")

    monkeypatch.setattr(road_segments, "_refresh_segments_for_labels", boom)
    assert road_segments.refresh_segments_for_labels(db, ["f1.jpg"]) == []


def test_segment_queue_offers_only_current_imagery(segment_store, monkeypatch):
    """Labels on imagery > HUMAN_LABEL_MAX_LAG_DAYS older than the newest frame
    neither reserve the area nor are their old frames offered (8107349:0 bug)."""
    import datetime as dt

    db, sid = segment_store
    old, new = dt.date(2024, 6, 1), dt.date(2025, 9, 1)
    rows = store._frame_rows(db)
    dated = [r[:7] + ((new if r[0] == 2 else old),) + r[8:] for r in rows]
    monkeypatch.setattr(store, "_frame_rows", lambda db: dated)
    monkeypatch.setattr(store, "image_files", lambda: {f"f{i}.jpg" for i in range(1, 9)})
    real = db.execute

    def execute(query, params=None):
        if "FROM training_data" in str(query):
            return [("f1.jpg",)]          # an old-imagery label right next to frame 2
        return real(query, params)

    monkeypatch.setattr(db, "execute", execute)
    result, *_ = store.build_segment(db, sid, 20)
    assert [it.frame.id for it in result.items] == [2]
