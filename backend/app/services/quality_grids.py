"""Zoomed-out quality grids built from road data (not raw frames).

* ``kozut_grid``: the official Magyar Közút IRI per grid cell, from the
  precomputed ``kozut.meres_cells`` (admin layer below the segment zoom).
* ``effective_grid``: the public quality grid under ``KOZUT_PUBLIC=1``. It reads
  ``road_segments`` with the same effective-quality rule as the segment layer
  (Közút where eligible, the model elsewhere), so the overview matches the
  segments. Each segment is sampled along its length, so cells are
  length-weighted averages.

Both return the ``roadQualityGrid`` shape: ``{"cell", "cells": [[swLat, swLng, value]]}``.
"""
from __future__ import annotations

import math
from typing import Optional

from sqlalchemy import text

from app.services.map_aggregation import grid_cell_size_for_zoom
from app.services.segment_read import KOZUT_MIN_COVERAGE

# kozut.meres_cells holds cells of this zoom's grid; every coarser zoom's cell
# is an exact union of 2^k × 2^k of them (cell sizes halve per zoom level).
KOZUT_CELL_BASE_ZOOM = 12
# Sampling step along segments for effective_grid: fine enough for the finest
# grid cells (zoom 13 ≈ 150 m), at least one sample per segment when coarse.
_MIN_SAMPLE_STEP_M = 50.0
_M_PER_DEG = 111_000.0

Bbox = Optional[tuple[float, float, float, float]]

REFRESH_KOZUT_CELLS = (
    "DELETE FROM kozut.meres_cells",
    """
    INSERT INTO kozut.meres_cells (i, j, iri_len, len_m)
    SELECT floor(ST_Y(mid) / :base)::int, floor(ST_X(mid) / :base)::int,
           sum(irij * len_m), sum(len_m)
    FROM (
        SELECT mid, irij, ST_Length(CAST(geom AS geography)) AS len_m
        FROM kozut.meres
        WHERE irij >= 0 AND irij < 'Infinity' AND mid IS NOT NULL AND NOT ST_IsEmpty(geom)
    ) AS valid
    WHERE len_m > 0
    GROUP BY 1, 2
    """,
    "ANALYZE kozut.meres_cells",
)


def kozut_base_cell() -> float:
    return grid_cell_size_for_zoom(KOZUT_CELL_BASE_ZOOM)


def refresh_kozut_cells(conn) -> int:
    """Rebuild kozut.meres_cells from kozut.meres (inside the caller's transaction)."""
    base = kozut_base_cell()
    for sql in REFRESH_KOZUT_CELLS:
        conn.execute(text(sql), {"base": base})
    return conn.execute(text("SELECT count(*) FROM kozut.meres_cells")).scalar_one()


def kozut_grid_factor(zoom: int) -> int:
    """How many base cells per side make one cell at this zoom."""
    return 2 ** max(0, KOZUT_CELL_BASE_ZOOM - int(zoom))


def kozut_grid(db, zoom: int, bbox: Bbox) -> list[tuple[float, float, float]]:
    """[(swLat, swLng, length-weighted IRI)] at this zoom (zoom <= base zoom)."""
    base = kozut_base_cell()
    factor = kozut_grid_factor(zoom)
    params: dict = {"factor": factor}
    where = ""
    if bbox is not None:
        min_lng, min_lat, max_lng, max_lat = bbox
        where = "WHERE i BETWEEN :i0 AND :i1 AND j BETWEEN :j0 AND :j1"
        params.update(
            i0=math.floor(min_lat / base) - factor, i1=math.floor(max_lat / base) + factor,
            j0=math.floor(min_lng / base) - factor, j1=math.floor(max_lng / base) + factor,
        )
    db.execute(text("SET LOCAL jit = off"))
    rows = db.execute(text(f"""
        SELECT floor(i::float8 / :factor)::int AS ci, floor(j::float8 / :factor)::int AS cj,
               sum(iri_len) / sum(len_m) AS iri
        FROM kozut.meres_cells {where}
        GROUP BY 1, 2
    """), params).fetchall()
    cell = base * factor
    return [(row.ci * cell, row.cj * cell, float(row.iri)) for row in rows]


def sample_step_m(cell_deg: float) -> float:
    return max(_MIN_SAMPLE_STEP_M, cell_deg * _M_PER_DEG / 2)


EFFECTIVE_GRID = """
    SELECT floor(ST_Y(p.geom) / :cell) AS ci, floor(ST_X(p.geom) / :cell) AS cj,
           sum(q.value * q.weight) / sum(q.weight) AS avg_rqi,
           bool_or(q.kozut) AS kozut
    FROM road_segments s
    CROSS JOIN LATERAL (
        SELECT LEAST(1.0, :step / GREATEST(s.length_m, 1.0)) AS fraction
    ) AS f
    CROSS JOIN LATERAL (
        SELECT CASE WHEN s.kozut_rqi IS NOT NULL AND s.kozut_coverage >= :min_coverage
                    THEN CAST(s.kozut_rqi AS float8) ELSE s.score END AS value,
               (s.kozut_rqi IS NOT NULL AND s.kozut_coverage >= :min_coverage) AS kozut,
               s.length_m * f.fraction AS weight
    ) AS q
    CROSS JOIN LATERAL ST_DumpPoints(ST_LineInterpolatePoints(s.geom, f.fraction, true)) AS p
    WHERE ((s.n_images > 0 AND s.score IS NOT NULL AND s.rqi IS NOT NULL)
           OR (s.kozut_rqi IS NOT NULL AND s.kozut_coverage >= :min_coverage))
      {bbox}
    GROUP BY 1, 2
"""


def effective_grid(db, cell: float, bbox: Bbox) -> tuple[list[tuple[float, float, float]], bool]:
    """([(swLat, swLng, avg effective RQI)], any cell uses Közút data) from
    road_segments (KOZUT_PUBLIC on). The flag drives the map attribution."""
    params: dict = {"cell": cell, "step": sample_step_m(cell), "min_coverage": KOZUT_MIN_COVERAGE}
    bbox_sql = ""
    if bbox is not None:
        min_lng, min_lat, max_lng, max_lat = bbox
        bbox_sql = "AND s.geom && ST_MakeEnvelope(:min_lng, :min_lat, :max_lng, :max_lat, 4326)"
        params.update(min_lng=min_lng, min_lat=min_lat, max_lng=max_lng, max_lat=max_lat)
    # JIT compilation costs ~0.7 s here and saves nothing on ~10k rows.
    db.execute(text("SET LOCAL jit = off"))
    rows = db.execute(text(EFFECTIVE_GRID.format(bbox=bbox_sql)), params).fetchall()
    cells = [(row.ci * cell, row.cj * cell, float(row.avg_rqi)) for row in rows]
    return cells, any(row.kozut for row in rows)
