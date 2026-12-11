"""Replace the local Magyar Közút pavement measurements from a headerless CSV."""
import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.core.paths import data_path  # noqa: E402


def load_kozut(csv_path: Path) -> int:
    from app.core.database import engine

    # The stage accepts all CSV fields. Only the columns used by the local
    # measurements table survive the import.
    with csv_path.open(encoding="utf-8", newline="") as source, engine.begin() as conn:
        with conn.connection.cursor() as cursor:
            cursor.execute("""
                CREATE TEMP TABLE kozut_csv (
                    region text, rid integer, kszam text, pkod integer,
                    kszelv text, vszelv text, rshossz double precision, rbal text,
                    roadev text, irij double precision, regyj text,
                    nyvertj double precision, nyvoj text, rstev integer, szto text,
                    tbtip text, zkod text, kutka text, euregio text, ewkt text
                ) ON COMMIT DROP
            """)
            cursor.copy_expert("COPY kozut_csv FROM STDIN WITH (FORMAT CSV)", source)
            if cursor.rowcount == 0:
                raise ValueError(f"No measurements in {csv_path}")

            cursor.execute("TRUNCATE kozut.meres")
            cursor.execute("""
                WITH transformed AS MATERIALIZED (
                    SELECT *, ST_Multi(ST_Transform(ST_GeomFromEWKT(ewkt), 4326)) AS geom
                    FROM kozut_csv
                )
                INSERT INTO kozut.meres (
                    region, rid, kszam, pkod, kszelv, vszelv, rshossz,
                    irij, nyvertj, rstev, roadev, geom, mid
                )
                SELECT region, rid, kszam, pkod, kszelv, vszelv, rshossz,
                       irij, nyvertj, rstev, COALESCE(roadev, ''), geom,
                       CASE WHEN ST_NumGeometries(geom) = 1
                            THEN ST_LineInterpolatePoint(ST_GeometryN(geom, 1), 0.5)
                            ELSE ST_ClosestPoint(geom, ST_Centroid(geom))
                       END
                FROM transformed
            """)
            count = cursor.rowcount
            cursor.execute("ANALYZE kozut.meres")
        refresh_derived(conn)
    return count


def refresh_derived(conn) -> None:
    """Rebuild what is derived from kozut.meres: the zoomed-out grid cells and
    the compact national layer (both published with --with-kozut)."""
    from app.services.kozut_layer import refresh_kozut_layer
    from app.services.quality_grids import refresh_kozut_cells

    print(f"Refreshed {refresh_kozut_cells(conn):,} zoomed-out grid cells in kozut.meres_cells")
    print(f"Refreshed {refresh_kozut_layer(conn):,} sections in kozut.layer")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, nargs="?", default=data_path("kozut", "kozut_segments.csv"))
    parser.add_argument("--derived-only", "--cells-only", action="store_true",
                        help="only rebuild kozut.meres_cells and kozut.layer from the loaded kozut.meres")
    args = parser.parse_args()
    if settings.PUBLIC_READ_ONLY:
        parser.error("Közút data can only be imported into the full backend")
    if args.derived_only:
        from app.core.database import engine

        with engine.begin() as conn:
            refresh_derived(conn)
        return
    print(f"Loaded {load_kozut(args.csv):,} sections into kozut.meres")


if __name__ == "__main__":
    main()
