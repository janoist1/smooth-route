"""Recompute road-segment quality from the local Magyar Közút measurements."""
import argparse
import csv
from io import StringIO
from pathlib import Path
import sys

from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.graphql.kozut import iri_level  # noqa: E402
from app.services.road_segments import REBUILD_LOCK_KEY  # noqa: E402
from app.services.segment_read import KOZUT_MIN_COVERAGE  # noqa: E402


MATCH_DISTANCE_M = 15.0
MAX_BEARING_DIFF_DEG = 30.0

# The expanded envelope can use the existing GiST on m.geom. Its 0.0003°
# margin is wider than 15 m in either axis across Hungary. After that coarse
# join, check the midpoint distance in metres and work in Hungary's EPSG:23700.
MATCHES = text("""
    WITH candidates AS MATERIALIZED (
        SELECT s.id, s.n_images, m.irij,
               CASE WHEN m.nyvertj >= 0 AND m.nyvertj < 'Infinity' THEN m.nyvertj * 1000 END AS rut_mm,
               m.rstev, m.roadev,
               ST_Transform(s.geom, 23700) AS segment,
               ST_Transform(m.geom, 23700) AS section,
               ST_Transform(m.mid, 23700) AS mid
        FROM road_segments s
        JOIN kozut.meres m
          ON m.geom && ST_Expand(s.geom, 0.0003)
         AND ST_DWithin(CAST(m.mid AS geography), CAST(s.geom AS geography), :distance_m)
        WHERE m.irij >= 0 AND m.irij < 'Infinity'
          -- Service roads run parallel to measured main roads within 15 m and
          -- would borrow their IRI; keep one only when its name/ref is the
          -- section's road number.
          AND (s.highway IS DISTINCT FROM 'service' OR trim(s.road_name) = trim(m.kszam))
    ), aligned AS MATERIALIZED (
        SELECT c.*
        FROM candidates c
        CROSS JOIN LATERAL (
            SELECT part.geom
            FROM ST_Dump(ST_LineMerge(c.section)) AS part
            WHERE ST_Length(part.geom) > 0
            ORDER BY ST_Distance(part.geom, c.mid), part.path
            LIMIT 1
        ) AS nearest
        CROSS JOIN LATERAL (
            SELECT ST_LineLocatePoint(c.segment, c.mid), ST_LineLocatePoint(nearest.geom, c.mid),
                   5 / NULLIF(ST_Length(c.segment), 0), 5 / ST_Length(nearest.geom)
        ) AS pos(segment_mid, section_mid, segment_step, section_step)
        CROSS JOIN LATERAL (
            SELECT ST_Azimuth(
                       ST_LineInterpolatePoint(c.segment, GREATEST(0, pos.segment_mid - pos.segment_step)),
                       ST_LineInterpolatePoint(c.segment, LEAST(1, pos.segment_mid + pos.segment_step))
                   ) - ST_Azimuth(
                       ST_LineInterpolatePoint(nearest.geom, GREATEST(0, pos.section_mid - pos.section_step)),
                       ST_LineInterpolatePoint(nearest.geom, LEAST(1, pos.section_mid + pos.section_step))
                   )
        ) AS bearing(diff)
        WHERE abs(cos(bearing.diff)) > cos(radians(:bearing_deg))
    ), corridors AS MATERIALIZED (
        SELECT a.id, a.n_images, a.irij, a.rut_mm, a.segment, dates.measured_on,
               ST_Buffer(a.section, :distance_m, 'endcap=flat') AS corridor
        FROM aligned a
        CROSS JOIN LATERAL (
            SELECT max(CASE WHEN pg_input_is_valid(iso_day, 'date') THEN CAST(iso_day AS date) END)
            FROM (VALUES (trim(a.roadev)), (CAST(a.rstev AS text))) AS source(raw_day)
            CROSS JOIN LATERAL (
                SELECT substr(raw_day, 1, 4) || '-' || substr(raw_day, 5, 2) || '-' || substr(raw_day, 7, 2)
            ) AS formatted(iso_day)
            WHERE raw_day ~ '^[0-9]{8}$'
        ) AS dates(measured_on)
    ), section_overlaps AS MATERIALIZED (
        SELECT *, ST_Length(ST_Intersection(segment, corridor)) AS overlap_m
        FROM corridors
    )
    SELECT id, n_images,
           sum(irij * overlap_m) / sum(overlap_m) AS iri,
           avg(rut_mm) AS rut_mm, max(measured_on) AS measured_on,
           LEAST(1.0, ST_Length(ST_Intersection(segment, ST_Union(corridor))) / ST_Length(segment)) AS coverage
    FROM section_overlaps
    WHERE overlap_m > 0
    GROUP BY id, n_images, segment
""")

# A left join also clears old measurements on segments that ceased to match.
# Skip unchanged rows to keep repeated runs from creating dead tuples.
UPDATE = text("""
    UPDATE road_segments s
    SET (kozut_iri, kozut_rut_mm, kozut_rqi, kozut_measured_on, kozut_coverage)
      = (m.iri, m.rut_mm, m.rqi, m.measured_on, m.coverage)
    FROM road_segments existing LEFT JOIN kozut_matches m USING (id)
    WHERE s.id = existing.id
      AND (s.kozut_iri, s.kozut_rut_mm, s.kozut_rqi, s.kozut_measured_on, s.kozut_coverage)
          IS DISTINCT FROM (m.iri, m.rut_mm, m.rqi, m.measured_on, m.coverage)
""")


def apply_kozut(dry_run: bool) -> None:
    from app.core.database import engine

    with engine.begin() as conn:
        if dry_run:
            conn.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        else:
            conn.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": REBUILD_LOCK_KEY})
        total = conn.execute(text("SELECT count(*) FROM road_segments")).scalar_one()
        matches = conn.execute(MATCHES, {
            "distance_m": MATCH_DISTANCE_M, "bearing_deg": MAX_BEARING_DIFF_DEG,
        }).fetchall()
        eligible = sum(row.coverage >= KOZUT_MIN_COVERAGE for row in matches)
        image_free = sum(row.coverage >= KOZUT_MIN_COVERAGE and row.n_images == 0 for row in matches)

        updated = None
        if not dry_run:
            conn.execute(text("""
                CREATE TEMP TABLE kozut_matches (
                    id text PRIMARY KEY, iri double precision, rut_mm double precision,
                    rqi integer, measured_on date, coverage double precision
                ) ON COMMIT DROP
            """))
            payload = StringIO()
            writer = csv.writer(payload)
            for row in matches:
                level = iri_level(row.iri)
                writer.writerow((row.id, row.iri, row.rut_mm, level.value if level else None,
                                 row.measured_on, row.coverage))
            payload.seek(0)
            with conn.connection.cursor() as cursor:
                cursor.copy_expert("COPY kozut_matches FROM STDIN WITH (FORMAT CSV)", payload)
            conn.execute(text("ANALYZE kozut_matches"))
            updated = conn.execute(UPDATE).rowcount

    print(f"Matched {len(matches):,} of {total:,} road segments. "
          f"{eligible:,} meet {KOZUT_MIN_COVERAGE:.0%} coverage, including {image_free:,} without images.")
    if dry_run:
        print("DRY RUN: database untouched.")
    else:
        print(f"Updated {updated:,} road segments, including cleared matches.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="report matches without writing")
    args = parser.parse_args()
    if settings.PUBLIC_READ_ONLY:
        parser.error("Közút data can only be applied to the full backend")
    apply_kozut(args.dry_run)


if __name__ == "__main__":
    main()
