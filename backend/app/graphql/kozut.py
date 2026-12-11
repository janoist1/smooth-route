"""Map queries for the official Magyar Közút pavement measurements.

Research access only (a valid personal code or a signed-in admin); served on
the public deploy too, from the compact national layer (kozut.layer) and the
precomputed grid cells (kozut.meres_cells).
"""
from datetime import date
import json
from math import isfinite
from pathlib import Path

from sqlalchemy import text
import strawberry
from strawberry.scalars import JSON

from app.core.rqi_scale import RqiLevel, SCALE
from app.graphql.limits import validate_viewport
from app.graphql.permissions import HasResearchAccess
from app.graphql.resolver_helpers import get_db_session
from app.services.map_aggregation import grid_cell_size_for_zoom
from app.services.segment_read import (
    MAX_SEGMENTS_PER_REQUEST,
    should_serve_segments,
    simplify_tolerance_deg,
)


_CUTPOINTS = json.loads(
    (Path(__file__).resolve().parents[2] / "config" / "kozut_iri_cutpoints.json").read_text(
        encoding="utf-8",
    ),
)


def iri_level(iri: float | None) -> RqiLevel | None:
    if iri is None or not isfinite(iri) or iri < 0:
        return None
    for level in SCALE.levels[:-1]:
        if iri <= _CUTPOINTS[level.key]:
            return level
    return SCALE.levels[-1]


def _measurement(value: float | None) -> float | None:
    if value is None:
        return None
    value = float(value)
    return value if isfinite(value) and value >= 0 else None


def _parse_date(value: int | str | None) -> date | None:
    raw = str(value).strip()
    if len(raw) != 8 or not raw.isdigit():
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


@strawberry.type
class KozutSegment:
    id: strawberry.ID
    road_number: str
    iri: float | None
    iri_grade: int | None
    rut_mm: float | None
    measured_on: date | None
    geojson: JSON


@strawberry.type
class KozutQuery:
    @strawberry.field(permission_classes=[HasResearchAccess])
    def kozut_grid(self, bbox: list[float], zoom: int) -> JSON:
        """Zoomed-out official measurements: `{cell, cells: [[swLat, swLng, grade, iri]]}`.

        Length-weighted IRI per grid cell (same cell size as roadQualityGrid),
        graded with the IRI cut-points. Precomputed by load_kozut.py; returns
        no cells at or above the segment zoom (kozutSegments serves those).
        """
        from app.services.quality_grids import KOZUT_CELL_BASE_ZOOM, kozut_grid

        zoom, bounds = validate_viewport(zoom, bbox, require_bbox=True)
        cell = grid_cell_size_for_zoom(zoom)
        if should_serve_segments(zoom) or zoom > KOZUT_CELL_BASE_ZOOM:
            return JSON({"cell": cell, "cells": []})
        db = get_db_session()
        try:
            rows = kozut_grid(db, zoom, bounds)
        finally:
            db.close()
        cells = []
        for sw_lat, sw_lng, iri in rows:
            level = iri_level(iri)
            if level is not None:
                cells.append([round(sw_lat, 6), round(sw_lng, 6), level.value, round(iri, 2)])
        return JSON({"cell": cell, "cells": cells})

    @strawberry.field(permission_classes=[HasResearchAccess])
    def kozut_segments(self, bbox: list[float], zoom: int) -> list[KozutSegment]:
        """Official pavement measurements (100 m sections) in the viewport."""

        zoom, bounds = validate_viewport(zoom, bbox, require_bbox=True)
        if bounds is None or not should_serve_segments(zoom):
            return []

        min_lng, min_lat, max_lng, max_lat = bounds
        tolerance = simplify_tolerance_deg(zoom)
        geom = "ST_Simplify(geom, :tol, true)" if tolerance else "geom"
        db = get_db_session()
        try:
            rows = db.execute(text(f"""
                SELECT section, road_number, iri, rut_m, measured,
                       ST_AsGeoJSON({geom}, 6) AS geojson
                FROM kozut.layer
                WHERE geom && ST_MakeEnvelope(:west, :south, :east, :north, 4326)
                ORDER BY id
                LIMIT :limit
            """), {
                "west": min_lng, "south": min_lat, "east": max_lng, "north": max_lat,
                "tol": tolerance, "limit": MAX_SEGMENTS_PER_REQUEST,
            }).fetchall()
        finally:
            db.close()

        segments = []
        for row in rows:
            iri = _measurement(row.iri)
            level = iri_level(iri)
            rut = _measurement(row.rut_m)
            segments.append(KozutSegment(
                id=strawberry.ID(row.section),
                road_number=str(row.road_number),
                iri=iri,
                iri_grade=level.value if level is not None else None,
                rut_mm=rut * 1000 if rut is not None else None,
                measured_on=_parse_date(row.measured),
                geojson=JSON(json.loads(row.geojson)),
            ))
        return segments
