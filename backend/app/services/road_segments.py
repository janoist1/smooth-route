"""Road-segment builder: frames + OSM ways → the ``road_segments`` table.

Pipeline (write side; the GraphQL read side is ``segment_read.py``):

1. load the OSM ways of every tile that holds frames (``osm_overpass``,
   disk-cached — a rebuild normally needs no network),
2. stitch consecutive ways of the same road into longer lines
   (``osm_chains``) — OSM ways are often only tens of metres long,
3. snap every scored Street View frame to the nearest bearing-compatible
   line (``map_matching``),
4. cut every line into equal pieces of about
   ``segment_length_m`` and assign its frames by linear referencing,
5. aggregate per piece (``segment_aggregation``) and replace the stored rows.

Only unmeasured pieces within ``unmeasured_neighbourhood_m`` of a measured
piece are stored, with null scores, for route and frame disambiguation. A row's
``osm_way_id`` is the line's anchor — the smallest OSM way id of the stitched road — and
``piece_index`` counts the pieces along it.

Full vs. bbox rebuild: the road network and the cut are ALWAYS computed from
all tiles, so a bbox rebuild produces exactly the rows a full rebuild would —
it rewrites rows for the lines touching the bbox and their potential unmeasured
neighbours, while reading all frames for consistent neighbourhood membership.
That shortcut is valid only while the inputs of the stored rows (tile
set, aggregation config, engine version) are unchanged; they are fingerprinted
on the table, and on a mismatch a bbox rebuild silently becomes a full one.

``build_rows`` is pure and unit-tested; the functions below it do the DB I/O.
Everything here is local/offline code — it must never run on the request
path of the read-only deploy.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import math
import re
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Callable, Iterable, Mapping, Optional, Sequence, cast

from sqlalchemy import text

from app.core.rqi_scale import SCALE
from app.services.map_matching import (
    DEFAULT_MAX_BEARING_DIFF_DEG,
    DEFAULT_MAX_DISTANCE_M,
    LineIndex,
)
from app.services.osm_chains import merge_ways
from app.services.osm_overpass import (
    PAD_M,
    OverpassClient,
    OverpassError,
    Tile,
    Way,
    cache_path,
    pad_bounds,
    tile_of,
    tiles_for_points,
)
from app.services.segment_aggregation import (
    FrameObs,
    SegmentConfig,
    aggregate_frames,
    apply_unlabelled_area,
    confidence_level,
    config_to_dict,
    frame_p_bad,
    frame_score,
    frame_usable,
    load_config,
)
from app.services.segment_geometry import (
    LatLon,
    cumulative_lengths,
    line_substring,
    piece_index_for_offset,
    project_on_edge,
    split_count,
    to_local_xy,
)

logger = logging.getLogger(__name__)

# Serializes rebuilds (CLI vs. the job hook). App-unique advisory-lock key,
# next to MIGRATION_LOCK_KEY in app/core/migrations.py.
REBUILD_LOCK_KEY = 7245002

# Bump when the matching / stitching / cutting logic changes in a way that
# alters the rows: stored rows built by an older engine then force a full
# rebuild instead of being mixed with new ones by a bbox rebuild.
ENGINE_VERSION = 6  # 6: human labels override the model on their matched segment

Bounds = tuple[float, float, float, float]  # (south, west, north, east)


@dataclass(frozen=True)
class Frame:
    """One scored Street View frame as the builder needs it."""

    id: int
    lat: float
    lon: float
    heading: Optional[float]
    score: float
    p_bad: Optional[float] = None
    capture_date: Optional[dt.date] = None
    manual_rqi: Optional[float] = None


@dataclass
class BuildStats:
    mode: str = "full"
    tiles: int = 0
    tiles_missing: int = 0      # occupied but not cached (cached-only build)
    frames_no_osm: int = 0      # frames in those tiles, left out
    ways_loaded: int = 0
    lines: int = 0              # after stitching ways into roads
    lines_with_frames: int = 0
    pieces: int = 0             # all stored pieces, including unmeasured roads
    unmeasured_omitted: int = 0  # outside the measured-piece neighbourhood
    segments: int = 0           # pieces with data
    frames_total: int = 0
    frames_unscored: int = 0
    frames_unusable: int = 0    # frame_quality.usable == false
    frames_matched: int = 0
    frames_unmatched: int = 0
    classes: tuple[int, ...] = ()      # class labels of the configured scale
    class_counts: dict[int, int] = field(default_factory=dict)
    class_km: dict[int, float] = field(default_factory=dict)
    level_counts: dict[str, int] = field(default_factory=dict)
    level_km: dict[str, float] = field(default_factory=dict)
    labelled_points: Optional[int] = None   # None = unlabelled-area rule off
    capped_segments: int = 0
    capped_km: float = 0.0
    km: float = 0.0
    median_length_m: float = 0.0
    median_images: float = 0.0
    seconds: float = 0.0
    written: bool = False

    def report(self) -> list[str]:
        scored = self.frames_matched + self.frames_unmatched
        pct = 100.0 * self.frames_matched / scored if scored else 0.0
        out = [
            f"mode:                {self.mode}",
            f"OSM ways:            {self.ways_loaded} from {self.tiles} tiles "
            f"→ {self.lines} lines after stitching",
            *([f"  PARTIAL:           {self.tiles_missing} tiles not cached — "
               f"{self.frames_no_osm} frames there left out"] if self.tiles_missing else []),
            f"lines with frames:   {self.lines_with_frames}",
            f"segments with data:  {self.segments} ({self.km:.1f} km; "
            f"median {self.median_length_m:.0f} m, {self.median_images:.0f} frames) — "
            f"{self.pieces - self.segments} unmeasured pieces stored for matching",
            f"stored rows:         {self.pieces} "
            f"({self.pieces / self.segments if self.segments else 0.0:.2f}x measured; "
            f"{self.unmeasured_omitted} distant unmeasured pieces omitted)",
            f"frames:              {self.frames_total} total, "
            f"{self.frames_unscored} unscored + {self.frames_unusable} unusable (skipped)",
            f"  matched:           {self.frames_matched} ({pct:.1f} % of scored)",
            f"  unmatched:         {self.frames_unmatched}",
            "class distribution:",
        ]
        for rqi in self.classes:
            n = self.class_counts.get(rqi, 0)
            share = 100.0 * n / self.segments if self.segments else 0.0
            out.append(
                f"  RQI {rqi}: {n:6d} segments ({share:5.1f} %), "
                f"{self.class_km.get(rqi, 0.0):7.1f} km"
            )
        out.append(
            "confidence:          "
            + ", ".join(
                f"{lvl} {self.level_counts.get(lvl, 0)} ({self.level_km.get(lvl, 0.0):.1f} km)"
                for lvl in ("high", "medium", "low")
            )
        )
        if self.labelled_points is not None:
            out.append(
                f"unlabelled area:     {self.capped_segments} segments "
                f"({self.capped_km:.1f} km) capped — no human label nearby "
                f"({self.labelled_points} labelled frames)"
            )
        out.append(f"written to DB:       {'yes' if self.written else 'no (dry run)'}")
        out.append(f"duration:            {self.seconds:.1f} s")
        return out


# --------------------------------------------------------------------------
# Pure core
# --------------------------------------------------------------------------

class LabelIndex:
    """Grid hash of human-labelled frame positions: "is any label within
    ``radius_km`` of this point?" in O(1) per query."""

    def __init__(self, points: Iterable[LatLon], radius_km: float):
        self.r_m = radius_km * 1000.0
        self.cell = max(self.r_m, 1.0)
        self.grid: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)
        for lat, lon in points:
            x, y = self._xy(lat, lon)
            self.grid[(int(x // self.cell), int(y // self.cell))].append((x, y))

    @staticmethod
    def _xy(lat: float, lon: float) -> tuple[float, float]:
        return (lon * 111_320.0 * math.cos(math.radians(47.0)), lat * 111_320.0)

    def any_within(self, lat: float, lon: float) -> bool:
        x, y = self._xy(lat, lon)
        cx, cy = int(x // self.cell), int(y // self.cell)
        r2 = self.r_m * self.r_m
        for i in (cx - 1, cx, cx + 1):
            for j in (cy - 1, cy, cy + 1):
                for px, py in self.grid.get((i, j), ()):
                    if (px - x) ** 2 + (py - y) ** 2 <= r2:
                        return True
        return False


def segment_id(osm_way_id: int, piece_index: int) -> str:
    return f"{osm_way_id}:{piece_index}"


def _median(values: Sequence[float]) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2.0


class _MeasuredNeighbourhood:
    """Grid of measured edges; exact local edge distances after a bbox lookup.

    Checking edges, rather than vertices or midpoints, also retains long
    crossing pieces whose endpoints both lie outside the neighbourhood.
    """

    _CELL_DEG = 0.0005

    def __init__(self, pieces: Iterable[Sequence[LatLon]], radius_m: float):
        self.radius_m = radius_m
        self.edges: list[tuple[LatLon, LatLon]] = []
        self.grid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for coords in pieces:
            for a, b in zip(coords, coords[1:]):
                edge_id = len(self.edges)
                self.edges.append((a, b))
                for cell in self._cells(a, b):
                    self.grid[cell].append(edge_id)

    def _cells(self, a: LatLon, b: LatLon, pad_m: float = 0.0):
        bounds = (min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]))
        south, west, north, east = pad_bounds(bounds, 1.01 * pad_m)
        for y in range(math.floor(south / self._CELL_DEG), math.floor(north / self._CELL_DEG) + 1):
            for x in range(math.floor(west / self._CELL_DEG), math.floor(east / self._CELL_DEG) + 1):
                yield y, x

    def touches(self, coords: Sequence[LatLon]) -> bool:
        for a, b in zip(coords, coords[1:]):
            candidates = {i for cell in self._cells(a, b, self.radius_m)
                          for i in self.grid.get(cell, ())}
            for i in candidates:
                c, d = self.edges[i]
                bx, by = to_local_xy(a, b)
                cx, cy = to_local_xy(a, c)
                dx, dy = to_local_xy(a, d)
                cross = bx * (dy - cy) - by * (dx - cx)
                if abs(cross) > 1e-12:
                    along_ab = (cx * (dy - cy) - cy * (dx - cx)) / cross
                    along_cd = (cx * by - cy * bx) / cross
                    if 0 <= along_ab <= 1 and 0 <= along_cd <= 1:
                        return True  # edges intersect even if all vertices are far away
                if min(project_on_edge(a, c, d)[1], project_on_edge(b, c, d)[1],
                       project_on_edge(c, a, b)[1], project_on_edge(d, a, b)[1]) <= self.radius_m:
                    return True
        return False


def build_rows(
    lines: Mapping[int, Way],
    frames: Sequence[Frame],
    cfg: SegmentConfig,
    today: Optional[dt.date] = None,
    *,
    only_ids: Optional[set[int]] = None,
    max_distance_m: float = DEFAULT_MAX_DISTANCE_M,
    max_bearing_diff_deg: float = DEFAULT_MAX_BEARING_DIFF_DEG,
    labelled: Optional[Sequence[LatLon]] = None,
) -> tuple[list[dict], BuildStats]:
    """Snap ``frames`` to ``lines``, cut and aggregate. Returns (rows, stats).

    ``lines`` are the roads to cut (stitched ways, or raw ways). One row per
    measured piece, plus unmeasured pieces touching the configured neighbourhood.

    ``only_ids`` limits which lines are turned into rows (bbox rebuild);
    matching still considers EVERY line, so a frame is never pulled onto a
    target line just because its true, nearer line is not being rebuilt.

    ``labelled`` = positions of human-labelled frames for the unlabelled-area
    cap (``cfg.unlabelled_area``); None leaves the rule off.
    """
    today = today or dt.date.today()
    stats = BuildStats(lines=len(lines), frames_total=len(frames))
    label_index = None
    if labelled is not None and cfg.unlabelled_area.radius_km > 0:
        label_index = LabelIndex(labelled, cfg.unlabelled_area.radius_km)
        stats.labelled_points = len(labelled)
    index = LineIndex(lines.values())

    by_line: dict[int, list[tuple[float, Frame]]] = defaultdict(list)
    for frame in frames:
        match = index.snap(
            (frame.lat, frame.lon), frame.heading,
            max_distance_m=max_distance_m, max_bearing_diff_deg=max_bearing_diff_deg,
        )
        if match is None:
            stats.frames_unmatched += 1
            continue
        stats.frames_matched += 1
        by_line[cast(int, match.line_id)].append((match.offset_m, frame))  # OSM way ids

    # Use every measured piece, including ones outside only_ids. Otherwise a
    # bbox rebuild could drop a rival road that the full build would retain.
    measured_geometry: list[list[LatLon]] = []
    for line_id, observations in by_line.items():
        line = lines[line_id]
        cum = cumulative_lengths(line.coords)
        total = cum[-1]
        count = split_count(total, cfg.segment_length_m)
        step = total / count
        occupied = {piece_index_for_offset(offset, total, count) for offset, _ in observations}
        measured_geometry.extend(
            line_substring(line.coords, cum, i * step, (i + 1) * step) for i in sorted(occupied)
        )
    neighbourhood = _MeasuredNeighbourhood(measured_geometry, cfg.unmeasured_neighbourhood_m)

    rows: list[dict] = []
    class_counts: Counter = Counter()
    class_km: defaultdict[int, float] = defaultdict(float)
    level_counts: Counter = Counter()
    level_km: defaultdict[str, float] = defaultdict(float)
    for line_id in sorted(lines):
        if only_ids is not None and line_id not in only_ids:
            continue
        line = lines[line_id]
        if by_line[line_id]:
            stats.lines_with_frames += 1
        cum = cumulative_lengths(line.coords)
        total = cum[-1]
        n_pieces = split_count(total, cfg.segment_length_m)
        piece_len = total / n_pieces

        buckets: dict[int, list[FrameObs]] = defaultdict(list)
        # Sorted by frame id so the aggregate does not depend on input order.
        for offset, frame in sorted(by_line[line_id], key=lambda item: item[1].id):
            buckets[piece_index_for_offset(offset, total, n_pieces)].append(
                FrameObs(frame.score, frame.p_bad, frame.capture_date, frame.manual_rqi)
            )

        for i in range(n_pieces):
            agg = aggregate_frames(buckets[i], cfg, today)
            coords = (
                list(line.coords) if n_pieces == 1
                else line_substring(line.coords, cum, i * piece_len, (i + 1) * piece_len)
            )
            if not buckets[i] and not neighbourhood.touches(coords):
                stats.unmeasured_omitted += 1
                continue
            confidence, capped = agg.confidence, False
            if label_index is not None and agg.n_images and not agg.human_checked:
                mid_lat = sum(c[0] for c in coords) / len(coords)
                mid_lon = sum(c[1] for c in coords) / len(coords)
                confidence, capped = apply_unlabelled_area(
                    agg.confidence, label_index.any_within(mid_lat, mid_lon), cfg)
            if capped:
                stats.capped_segments += 1
                stats.capped_km += piece_len / 1000.0
            rows.append({
                "id": segment_id(line_id, i),
                "osm_way_id": line_id,
                "piece_index": i,
                "coords": coords,
                "length_m": piece_len,
                "road_name": line.name,
                "highway": line.highway,
                "maxspeed_kmh": getattr(line, "maxspeed", None),
                "n_images": agg.n_images,
                "human_checked": agg.human_checked,
                "n_human_labels": agg.n_human_labels,
                "model_score": agg.model_score,
                "model_rqi": agg.model_rqi,
                "score": agg.score,
                "rqi": agg.rqi,
                "p_bad": agg.p_bad,
                "confidence": confidence,
                "unlabelled_area": capped,
                "capture_date_min": agg.capture_date_min,
                "capture_date_max": agg.capture_date_max,
            })
            if agg.rqi is None:
                continue
            level = "high" if agg.human_checked else confidence_level(confidence, agg.n_images, cfg)
            rqi = agg.rqi
            class_counts[rqi] += 1
            class_km[rqi] += piece_len / 1000.0
            level_counts[level] += 1
            level_km[level] += piece_len / 1000.0

    measured = [r for r in rows if r["n_images"] > 0]
    stats.pieces = len(rows)
    stats.segments = len(measured)
    stats.classes = (tuple(sorted(SCALE.values)) if cfg.scale.best_to_worst == SCALE.model_levels
                     else cfg.scale.ascending)
    stats.km = sum(r["length_m"] for r in measured) / 1000.0
    stats.median_length_m = _median([r["length_m"] for r in measured])
    stats.median_images = _median([r["n_images"] for r in measured])
    stats.class_counts = dict(class_counts)
    stats.class_km = dict(class_km)
    stats.level_counts = dict(level_counts)
    stats.level_km = dict(level_km)
    return rows, stats


def linestring_wkt(coords: Sequence[LatLon]) -> str:
    """WKT LineString (lon lat order) from ``(lat, lon)`` vertices."""
    return "LINESTRING(" + ", ".join(f"{lon!r} {lat!r}" for lat, lon in coords) + ")"


def bounds_of(points: Iterable[LatLon]) -> Optional[Bounds]:
    lats, lons = [], []
    for lat, lon in points:
        lats.append(lat)
        lons.append(lon)
    if not lats:
        return None
    return (min(lats), min(lons), max(lats), max(lons))


def bounds_intersect(a: Bounds, b: Bounds) -> bool:
    return not (a[2] < b[0] or b[2] < a[0] or a[3] < b[1] or b[3] < a[1])


def build_fingerprint(
    tiles: Mapping[Tile, int], cfg: SegmentConfig, merge: bool
) -> str:
    """Hash of everything the stored rows depend on besides the frames:
    the OSM tiles (id + cached size), the aggregation config, whether ways
    were stitched, and the engine version.
    """
    payload = {
        "engine": ENGINE_VERSION,
        "merge": bool(merge),
        "config": config_to_dict(cfg),
        "tiles": sorted([t[0], t[1], size] for t, size in tiles.items()),
    }
    return hashlib.sha1(json.dumps(payload, sort_keys=True).encode()).hexdigest()


# --------------------------------------------------------------------------
# DB I/O
# --------------------------------------------------------------------------

def occupied_tiles(db, tile_deg: float) -> set[Tile]:
    """Tiles that contain at least one frame (scored or not)."""
    rows = db.execute(
        text(
            "SELECT latitude, longitude FROM street_view_images "
            "WHERE latitude IS NOT NULL AND longitude IS NOT NULL"
        )
    ).fetchall()
    return tiles_for_points(((r[0], r[1]) for r in rows), tile_deg)


@dataclass
class FrameLoad:
    frames: list[Frame]
    unscored: int = 0      # no RQI yet
    unusable: int = 0      # frame_quality.usable == false


def load_frames(db, cfg: SegmentConfig, bounds: Optional[Bounds] = None) -> FrameLoad:
    """The frames the builder may use (optionally inside ``bounds``), plus how
    many were skipped as unscored / marked unusable. Only the metadata keys we
    need are pulled out of the (large) analysis_metadata JSON, server-side.
    """
    where = ["svi.latitude IS NOT NULL", "svi.longitude IS NOT NULL"]
    params: dict = {}
    if bounds is not None:
        where.append("svi.latitude BETWEEN :south AND :north")
        where.append("svi.longitude BETWEEN :west AND :east")
        params.update(south=bounds[0], west=bounds[1], north=bounds[2], east=bounds[3])
    rows = db.execute(
        text(
            f"""
            SELECT svi.id, svi.latitude, svi.longitude, svi.heading, svi.dino_rqi_score, svi.capture_date,
                   svi.analysis_metadata->>'dino_score' AS dino_score,
                   svi.analysis_metadata->>'dino_p_bad' AS dino_p_bad,
                   svi.analysis_metadata->'frame_quality'->>'usable' AS usable, td.manual_rqi
            FROM street_view_images svi
            LEFT JOIN training_data td ON td.image_filename = regexp_replace(svi.image_url, '^.*/', '')
            WHERE {" AND ".join(where)}
            ORDER BY svi.id
            """
        ),
        params,
    ).fetchall()

    return frames_from_rows(rows, cfg)


def frames_from_rows(rows: Iterable, cfg: SegmentConfig) -> FrameLoad:
    """Rows (id, latitude, longitude, heading, dino_rqi_score, capture_date,
    dino_score, dino_p_bad, usable) → usable, scored frames. Pure."""
    load = FrameLoad(frames=[])
    for r in rows:
        meta = {
            "dino_score": r.dino_score,
            "dino_p_bad": r.dino_p_bad,
            "frame_quality": {"usable": r.usable},
        }
        if not frame_usable(meta):
            load.unusable += 1
            continue
        score = frame_score(r.dino_rqi_score, meta)
        if score is None:
            load.unscored += 1
            continue
        load.frames.append(Frame(
            id=r.id, lat=r.latitude, lon=r.longitude, heading=r.heading,
            score=score, p_bad=frame_p_bad(r.dino_rqi_score, meta, cfg.scale),
            capture_date=r.capture_date, manual_rqi=getattr(r, "manual_rqi", None),
        ))
    return load


_LEGACY_NAME_RE = re.compile(r"^\d+_(-?\d+\.\d+)_(-?\d+\.\d+)_")


def load_labelled_points(db) -> list[LatLon]:
    """Positions of every human-labelled frame (training_data.manual_rqi set).

    Same join as ml/export_labels.sh (street_view_images.image_url =
    'images/' || image_filename); legacy ``<seq>_<lat>_<lon>_<heading>.jpg``
    files without a DB row carry their position in the name.
    """
    rows = db.execute(text(
        """
        SELECT td.image_filename, svi.latitude, svi.longitude
        FROM training_data td
        LEFT JOIN street_view_images svi ON svi.image_url = 'images/' || td.image_filename
        WHERE td.manual_rqi IS NOT NULL
        """
    )).fetchall()
    return labelled_points_from_rows(rows)


def labelled_points_from_rows(rows: Iterable) -> list[LatLon]:
    """(image_filename, latitude, longitude) rows → positions. Pure."""
    out: list[LatLon] = []
    for name, lat, lon in rows:
        if lat is not None and lon is not None:
            out.append((float(lat), float(lon)))
            continue
        m = _LEGACY_NAME_RE.match(name or "")
        if m:
            out.append((float(m.group(1)), float(m.group(2))))
    return out


_FINGERPRINT_RE = re.compile(r"^[0-9a-f]{40}$")
_COMMENT_PREFIX = "build:"


def stored_fingerprint(db) -> Optional[str]:
    """Fingerprint of the last FULL rebuild (kept as the table comment so it
    lives and dies with the rows; None when never built)."""
    comment = db.execute(
        text("SELECT obj_description('road_segments'::regclass, 'pg_class')")
    ).scalar()
    if comment and comment.startswith(_COMMENT_PREFIX):
        value = comment[len(_COMMENT_PREFIX):]
        if _FINGERPRINT_RE.match(value):
            return value
    return None


_INSERT = text(
    """
    INSERT INTO road_segments
        (id, osm_way_id, piece_index, geom, length_m, road_name, highway, maxspeed_kmh,
         n_images, score, rqi, p_bad, confidence, unlabelled_area,
         human_checked, n_human_labels, model_score, model_rqi,
         capture_date_min, capture_date_max, updated_at)
    VALUES
        (:id, :osm_way_id, :piece_index, ST_GeomFromText(:wkt, 4326), :length_m,
         :road_name, :highway, :maxspeed_kmh, :n_images, :score, :rqi, :p_bad, :confidence,
         :unlabelled_area, :human_checked, :n_human_labels, :model_score, :model_rqi, :capture_date_min, :capture_date_max, now())
    """
)


_KOZUT_COLUMNS = ("kozut_iri", "kozut_rut_mm", "kozut_rqi", "kozut_measured_on", "kozut_coverage")
_KOZUT_RESTORE = text(
    "UPDATE road_segments SET "
    + ", ".join(f"{c} = :{c}" for c in _KOZUT_COLUMNS)
    + " WHERE id = :id"
)


def _kozut_snapshot(db, only_ids: Optional[set[int]]) -> list[dict]:
    """The Közút columns (filled by scripts/apply_kozut.py) of the rows about
    to be replaced. Segment ids are stable across rebuilds, so a rebuild or a
    label refresh keeps them instead of silently dropping official data until
    the next apply_kozut run (which recomputes them exactly)."""
    if only_ids is not None and not only_ids:
        return []
    where = "kozut_coverage IS NOT NULL"
    params: dict = {}
    if only_ids is not None:
        where += " AND osm_way_id = ANY(:ids)"
        params["ids"] = sorted(only_ids)
    rows = db.execute(
        text(f"SELECT id, {', '.join(_KOZUT_COLUMNS)} FROM road_segments WHERE {where}"), params
    ).mappings().fetchall()
    return [dict(r) for r in rows]


def write_rows(
    db,
    rows: Sequence[dict],
    only_ids: Optional[set[int]] = None,
    fingerprint: Optional[str] = None,
) -> None:
    """Replace the stored segments in ONE transaction (readers keep seeing the
    old rows until the commit). ``only_ids=None`` → the whole table, and the
    fingerprint is recorded; otherwise only the rows of those lines.
    """
    try:
        db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": REBUILD_LOCK_KEY})
        kept = _kozut_snapshot(db, only_ids)
        if only_ids is None:
            db.execute(text("DELETE FROM road_segments"))
        elif only_ids:
            db.execute(
                text("DELETE FROM road_segments WHERE osm_way_id = ANY(:ids)"),
                {"ids": sorted(only_ids)},
            )
        payload = [
            {"maxspeed_kmh": None,  # rows built before T-47 lack it
             **{k: v for k, v in row.items() if k != "coords"},
             "wkt": linestring_wkt(row["coords"])}
            for row in rows
        ]
        for start in range(0, len(payload), 1000):
            db.execute(_INSERT, payload[start:start + 1000])
        if kept:
            db.execute(_KOZUT_RESTORE, kept)
        if only_ids is None and fingerprint is not None:
            if not _FINGERPRINT_RE.match(fingerprint):
                raise ValueError("fingerprint must be a sha1 hex digest")
            # COMMENT takes no bind parameters; the value is validated hex.
            db.execute(text(
                f"COMMENT ON TABLE road_segments IS '{_COMMENT_PREFIX}{fingerprint}'"
            ))
        db.commit()
    except Exception:
        db.rollback()
        raise


def rebuild_segments(
    db,
    *,
    bbox: Optional[Bounds] = None,
    cfg: Optional[SegmentConfig] = None,
    client: Optional[OverpassClient] = None,
    allow_fetch: bool = True,
    cached_only: bool = False,
    merge: bool = True,
    dry_run: bool = False,
    today: Optional[dt.date] = None,
    log: Callable[[str], None] = print,
) -> BuildStats:
    """Rebuild the segment table — fully, or the lines touching ``bbox`` and
    their neighbours (``(south, west, north, east)``). All frame measurements
    inform the bounded geometry selection. Idempotent: same inputs → same rows.

    ``merge=False`` cuts every OSM way on its own (no stitching).

    ``cached_only=True`` builds from the OSM tiles already on disk and leaves
    out the frames of tiles that are not (a partial layer while Overpass is
    slow or unreachable). The next normal build sees a different tile set and
    rebuilds everything.

    Raises ``OverpassError`` when a needed tile is neither cached nor
    fetchable; nothing is written in that case.
    """
    started = time.monotonic()
    cfg = cfg or load_config()
    if client is None:
        from app.core.paths import data_path

        client = OverpassClient(data_path("osm"), log=log)

    tiles = occupied_tiles(db, client.tile_deg)
    missing: set[Tile] = set()
    if cached_only:
        missing = {t for t in tiles if not client.is_cached(t)}
        tiles -= missing
    ways = client.load_ways(tiles, allow_fetch=allow_fetch and not cached_only)
    lines = merge_ways(ways) if merge else dict(ways)
    fingerprint = build_fingerprint(
        {t: cache_path(client.cache_dir, t, client.tile_deg).stat().st_size for t in tiles},
        cfg, merge,
    )

    only_ids: Optional[set[int]] = None
    if bbox is not None and not dry_run and stored_fingerprint(db) != fingerprint:
        log("road segments: OSM tiles / config / engine changed since the last "
            "full rebuild — doing a full rebuild instead of the bbox one")
        bbox = None

    if bbox is not None:
        area = pad_bounds(bbox, PAD_M)
        only_ids = {
            line_id for line_id, line in lines.items()
            if bounds_intersect(cast(Bounds, bounds_of(line.coords)), area)  # >= 2 vertices
        }
        # A changed measured piece can add/remove unmeasured neighbours even
        # beyond the original job box. Rewrite those lines in the same batch.
        extent = bounds_of(p for line_id in only_ids for p in lines[line_id].coords)
        if extent is not None:
            neighbourhood = pad_bounds(extent, 1.01 * cfg.unmeasured_neighbourhood_m)
            only_ids.update(
                line_id for line_id, line in lines.items()
                if bounds_intersect(cast(Bounds, bounds_of(line.coords)), neighbourhood)
            )
    # Neighbourhood membership depends on measured pieces outside the write
    # area too. Load their frames so partial and full builds make the same cut.
    if not dry_run:
        # Read labels while holding the same lock as label-save refreshes.
        db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": REBUILD_LOCK_KEY})
    load = load_frames(db, cfg)
    frames = load.frames

    no_osm = 0
    if missing:
        covered = [f for f in frames if tile_of(f.lat, f.lon, client.tile_deg) not in missing]
        no_osm = len(frames) - len(covered)
        frames = covered

    labelled = (load_labelled_points(db) if cfg.unlabelled_area.radius_km > 0
                else None)
    rows, stats = build_rows(lines, frames, cfg, today, only_ids=only_ids,
                             labelled=labelled)
    stats.mode = "full" if bbox is None else f"bbox {bbox} ({len(only_ids or ())} lines)"
    stats.tiles = len(tiles)
    stats.tiles_missing = len(missing)
    stats.frames_no_osm = no_osm
    stats.ways_loaded = len(ways)
    stats.frames_unscored = load.unscored
    stats.frames_unusable = load.unusable
    stats.frames_total = len(frames) + load.unscored + load.unusable + no_osm

    if not dry_run:
        write_rows(db, rows, only_ids, fingerprint)
        stats.written = True
    stats.seconds = time.monotonic() - started
    return stats


def refresh_segments_for_labels(db, image_filenames: Sequence[str]) -> list[str]:
    """Re-aggregate only segments owning these frames, inside the label transaction.

    Reuse the read-side's exact usable frame set and rival-road matching. No
    OSM fetch, geometry rebuild or commit; undo/removal restores the model when
    the last label disappears. Best effort, like the job hooks: it runs in a
    SAVEPOINT, and a failure is logged and never costs the owner's label (the
    next segment rebuild repairs the segment).
    """
    try:
        with db.begin_nested():
            return _refresh_segments_for_labels(db, image_filenames)
    except Exception:
        logger.exception("segment refresh after a label change failed: %s", list(image_filenames))
        return []


def _refresh_segments_for_labels(db, image_filenames: Sequence[str]) -> list[str]:
    from app.services.segment_read import frames_on_segment, segment_id_for_point

    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": REBUILD_LOCK_KEY})
    db.flush()  # text queries must see pending ORM label saves/deletions
    points = db.execute(text(
        "SELECT latitude, longitude, heading FROM street_view_images "
        "WHERE regexp_replace(image_url, '^.*/', '') = ANY(:names) "
        "AND latitude IS NOT NULL AND longitude IS NOT NULL"
    ), {"names": list(image_filenames)}).fetchall()
    ids = {sid for lat, lon, heading in points
           if (sid := segment_id_for_point(db, lat, lon, heading)) is not None}
    if not ids:
        return []
    cfg = load_config()
    label_index = LabelIndex(load_labelled_points(db), cfg.unlabelled_area.radius_km)
    for sid in sorted(ids):
        frames = frames_on_segment(db, sid)
        agg = aggregate_frames([
            FrameObs(f.score, f.p_bad, f.capture_date, f.manual_rqi) for f in frames
        ], cfg)
        confidence, capped = agg.confidence, False
        if not agg.human_checked:
            mid = db.execute(text(
                "SELECT avg(ST_Y(p.geom)), avg(ST_X(p.geom)) "
                "FROM road_segments s CROSS JOIN LATERAL ST_DumpPoints(s.geom) p WHERE s.id = :id"
            ), {"id": sid}).one()
            confidence, capped = apply_unlabelled_area(
                confidence, label_index.any_within(*mid), cfg)
        db.execute(text("""
            UPDATE road_segments
            SET n_images = :n_images, score = :score, rqi = :rqi, p_bad = :p_bad,
                confidence = :confidence, unlabelled_area = :unlabelled_area,
                human_checked = :human_checked, n_human_labels = :n_human_labels,
                model_score = :model_score, model_rqi = :model_rqi,
                capture_date_min = :capture_date_min, capture_date_max = :capture_date_max,
                updated_at = now()
            WHERE id = :id
        """), {
            "id": sid, "n_images": agg.n_images, "score": agg.score, "rqi": agg.rqi,
            "p_bad": agg.p_bad, "confidence": confidence, "unlabelled_area": capped,
            "human_checked": agg.human_checked, "n_human_labels": agg.n_human_labels,
            "model_score": agg.model_score, "model_rqi": agg.model_rqi,
            "capture_date_min": agg.capture_date_min, "capture_date_max": agg.capture_date_max,
        })
    return sorted(ids)


def _refresh(
    describe: str,
    pick_bbox: Callable[[object], tuple[Optional[Bounds], bool]],
    log: Callable[[str], None],
    db=None,
) -> Optional[BuildStats]:
    """Shared body of the job hooks. Never raises — the segment layer is a
    derived view and must not fail the job that produced the data. Overpass
    gets ONE quick attempt per uncached tile; if it is unreachable the refresh
    is skipped (the next ``build_segments.py`` run catches up).
    """
    from app.core.paths import data_path

    if db is None:
        from app.core.database import SessionLocal

        db = SessionLocal()
    try:
        bbox, proceed = pick_bbox(db)
        if not proceed:
            log(f"road segments: {describe}: nothing to refresh")
            return None
        client = OverpassClient(data_path("osm"), retries=0, timeout_s=60.0, log=log)
        stats = rebuild_segments(db, bbox=bbox, client=client, log=log)
        log(
            f"road segments: {describe}: {stats.segments} segments on "
            f"{stats.lines_with_frames} lines rewritten ({stats.mode}, {stats.seconds:.1f} s)"
        )
        return stats
    except OverpassError as exc:
        log(f"road segments: Overpass unavailable, refresh skipped ({exc})")
        return None
    except Exception:  # noqa: BLE001 — a derived view must never fail the job
        logger.exception("road segments: refresh failed, skipped")
        return None
    finally:
        db.close()


def refresh_segments_since(
    since: dt.datetime, log: Callable[[str], None] = print, db=None
) -> Optional[BuildStats]:
    """Route-job hook: bbox rebuild around the frames created since ``since``."""

    def pick(session) -> tuple[Optional[Bounds], bool]:
        row = session.execute(
            text(
                """
                SELECT min(latitude) AS south, min(longitude) AS west,
                       max(latitude) AS north, max(longitude) AS east, count(*) AS n
                FROM street_view_images
                WHERE created_at >= :since
                  AND latitude IS NOT NULL AND longitude IS NOT NULL
                """
            ),
            {"since": since},
        ).one()
        if not row.n:
            return None, False
        return (row.south, row.west, row.north, row.east), True

    return _refresh("new frames", pick, log, db)


def refresh_segments_full(log: Callable[[str], None] = print, db=None) -> Optional[BuildStats]:
    """Analysis-job hook: scores changed anywhere → full rebuild (from cache)."""
    return _refresh("scores changed", lambda _session: (None, True), log, db)
