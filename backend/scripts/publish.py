"""Publish local road data to the public (Neon) read-only DB.

Usage (from backend/):
    PUBLISH_DATABASE_URL='postgresql://...neon...' ../.venv/bin/python scripts/publish.py
    ../.venv/bin/python scripts/publish.py --dry-run     # read + report, write nothing
    ... scripts/publish.py --with-kozut   # + the derived Közút segment columns

WARNING: a bare publish (no --with-kozut) nulls the Közút columns on the
target: invited participants then see model data only (their codes stay
valid). Once research access is live, always publish with --with-kozut.

Research-access codes are NOT published: each environment manages its own
research_access table (live = Neon via the admin page /admin/kutatas, local =
the local DB). publish.py only migrates the table and, with --with-kozut,
checks that the public site's read-only role(s) (READONLY_DB_ROLES, default
web_ro) can read it; it never deletes or copies codes.

Release order and rollback: docs/RELEASE.md. Run it from the commit you are
about to deploy: the migrations and the column list must match that code.

Full-replaces street_view_images on the target with the public columns from the
local DB. Drops image_url (the public site links out to Street View instead of
serving stored images) and location (the map reads use plain lat/lng). Ensures
the target schema first via Alembic — on a fresh Neon DB this also runs
`CREATE EXTENSION postgis` and creates the tables.

road_segments (the road-segment layer, built locally by
scripts/build_segments.py) is full-replaced as well, in the SAME transaction,
so the public site never shows points and segments from different publishes.
This includes the bounded unmeasured neighbours: anonymous routeQuality needs
them to avoid borrowing a measured parallel road's score. The builder prunes
distant unmeasured pieces before they enter this table or the upload.
Run build_segments.py before publishing; if the local table is missing or
empty the target's segments are emptied too (and a warning is printed).
After rebuilding, apply_kozut.py fills the five per-segment Közút columns.
The source measurements in kozut.meres are never copied. Közút columns are
published only with --with-kozut; without it they go as NULL.

--with-kozut also full-replaces the national Közút layer the public site
serves to research participants and admins: kozut.layer (the compact 100 m
sections, ~360k rows) and kozut.meres_cells (zoomed-out grid), both rebuilt
locally by scripts/load_kozut.py. They are streamed with COPY in the same
transaction. Without --with-kozut both are emptied on the target.

The replace uses DELETE, not TRUNCATE: TRUNCATE holds an ACCESS EXCLUSIVE lock
until commit, so every live read on the public site would hang for the whole
upload. With DELETE, readers keep seeing the old rows until the commit.

--dry-run with PUBLISH_DATABASE_URL set also reports the target's state (Alembic
revision, pending migrations, row counts) over a read-only transaction.

The target URL is read from PUBLISH_DATABASE_URL (never hard-code it / commit it).
Use Neon's direct (unpooled) URL: migrations need a session, not PgBouncer.
"""
import argparse
import os
import sys

# Make the `app` package importable when run from backend/.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from alembic import command  # noqa: E402
from alembic.script import ScriptDirectory  # noqa: E402
from sqlalchemy import create_engine, inspect, select, text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.migrations import alembic_config  # noqa: E402
from app.core.secret_scan import find_secrets  # noqa: E402
from app.models.models import ResearchAccess, RoadSegment, StreetViewImage  # noqa: E402

# Columns the public site reads. image_url is omitted: the site shows a Street
# View deep-link. The model's location default derives geometry from lat/lon.
PUBLIC_COLUMNS = [
    "id",
    "latitude",
    "longitude",
    "heading",
    "pitch",
    "rqi_score",
    "dino_rqi_score",
    "damage_count",
    "damage_types",
    "analysis_metadata",
    "pano_id",
    "capture_date",  # Street View capture month → "Kép készült" on the card
    "created_at",
]

# Publish all segment columns. The derived Közút columns travel as NULL unless
# the publisher opts in (--with-kozut / PUBLISH_KOZUT=1): Közút data is licensed
# for research, so Neon holds none of it until Közút's written OK.
SEGMENT_COLUMNS = [c.name for c in RoadSegment.__table__.columns]
KOZUT_COLUMNS = tuple(c for c in SEGMENT_COLUMNS if c.startswith("kozut_"))


def kozut_opt_in(flag: bool) -> bool:
    return flag or os.environ.get("PUBLISH_KOZUT", "").strip().lower() in {"1", "true", "yes"}


def withhold_kozut(segments: list[dict], with_kozut: bool) -> list[dict]:
    """Segments as published: Közút columns kept only with the explicit opt-in."""
    if with_kozut:
        return segments
    return [{**s, **dict.fromkeys(KOZUT_COLUMNS)} for s in segments]

# research_access is per-environment (docs/SECURITY.md): never copied or
# cleared here; a research-enabled publish only checks the readers' grant.
ACCESS_TABLE = ResearchAccess.__tablename__


def readonly_roles() -> list[str]:
    """The public site's DB role(s); same env var as migration 0015."""
    raw = os.environ.get("READONLY_DB_ROLES", "web_ro")
    return [r.strip() for r in raw.split(",") if r.strip()]


def check_reader_grants(conn) -> None:
    """Fail loudly unless every read-only role can SELECT research_access.
    Without it each invite silently degrades to model-only results."""
    problems = []
    for role in readonly_roles():
        exists = conn.execute(text("SELECT 1 FROM pg_roles WHERE rolname = :r"),
                              {"r": role}).scalar()
        if not exists:
            problems.append(f"role {role!r} does not exist")
        elif not conn.execute(
                text("SELECT has_table_privilege(:r, :t, 'SELECT')"),
                {"r": role, "t": f"public.{ACCESS_TABLE}"}).scalar():
            problems.append(f"role {role!r} cannot SELECT {ACCESS_TABLE}")
    if problems:
        raise SystemExit(
            "Research access would not work on the public site: " + "; ".join(problems)
            + f". Set READONLY_DB_ROLES to the Vercel DATABASE_URL role(s) and/or run "
            f"GRANT SELECT ON {ACCESS_TABLE} TO <role>; nothing was published.")


BATCH = 2000

# Tables publish.py full-replaces, in this order, inside one transaction.
REPLACED_TABLES = (StreetViewImage.__tablename__, RoadSegment.__tablename__)


# The national Közút layer (research access only), copied with --with-kozut
# and emptied without it. Column lists are explicit: the target is migrated
# to the same revision first, so the shapes match.
KOZUT_TABLES = {
    "kozut.layer": ("section", "road_number", "iri", "rut_m", "measured", "geom"),
    "kozut.meres_cells": ("i", "j", "iri_len", "len_m"),
}


def kozut_counts(engine) -> dict[str, int]:
    with engine.connect() as conn:
        return {t: int(conn.execute(text(f"SELECT count(*) FROM {t}")).scalar() or 0)
                for t in KOZUT_TABLES}


def replace_kozut_tables(src_engine, conn, with_kozut: bool) -> dict[str, int]:
    """Empty the target's Közút layer tables; with --with-kozut stream the
    local rows in with COPY (inside the caller's transaction)."""
    import tempfile

    copied: dict[str, int] = {}
    tgt_cursor = conn.connection.cursor()
    for table, columns in KOZUT_TABLES.items():
        conn.execute(text(f"DELETE FROM {table}"))
        if not with_kozut:
            copied[table] = 0
            continue
        cols = ", ".join(columns)
        with tempfile.SpooledTemporaryFile(max_size=64 * 1024 * 1024, mode="w+b") as buf:
            raw = src_engine.raw_connection()
            try:
                raw.cursor().copy_expert(f"COPY (SELECT {cols} FROM {table}) TO STDOUT", buf)
            finally:
                raw.close()
            buf.seek(0)
            tgt_cursor.copy_expert(f"COPY {table} ({cols}) FROM STDIN", buf)
        copied[table] = int(conn.execute(text(f"SELECT count(*) FROM {table}")).scalar() or 0)
    if with_kozut and "kozut.layer" in copied:
        conn.execute(text("ANALYZE kozut.layer"))
    return copied


def replace_statements() -> list[str]:
    """Row-level deletes (readers keep the old snapshot until commit)."""
    return [f"DELETE FROM {table}" for table in REPLACED_TABLES]


def alembic_url(url: str) -> str:
    """Alembic's config is a ConfigParser: a literal '%' (URL-encoded password)
    must be doubled or set_main_option raises."""
    return url.replace("%", "%%")


def pending_revisions(cfg, current: str | None) -> list[str]:
    """Revisions `upgrade head` would apply after `current`, oldest first."""
    script = ScriptDirectory.from_config(cfg)
    revs = [r.revision for r in script.walk_revisions("base", "heads")]
    revs.reverse()  # walk_revisions yields newest first
    if current is None:
        return revs
    if current not in revs:
        raise SystemExit(f"Target is at unknown revision {current!r}; this checkout "
                         f"knows {revs[0]}..{revs[-1]}. Publish from the release commit.")
    return revs[revs.index(current) + 1:]


def target_state(target_url: str) -> dict:
    """Read-only look at the target: revision and row counts."""
    engine = create_engine(target_url)
    with engine.connect() as conn:
        conn.execute(text("SET TRANSACTION READ ONLY"))
        insp = inspect(conn)
        state = {"revision": None, "has_app_tables": insp.has_table("street_view_images")}
        if insp.has_table("alembic_version"):
            state["revision"] = conn.execute(
                text("SELECT version_num FROM alembic_version")).scalar()
        for table in REPLACED_TABLES:
            state[table] = (conn.execute(text(f"SELECT count(*) FROM {table}")).scalar()
                            if insp.has_table(table) else None)
    engine.dispose()
    return state


def check_target(cfg, target_url: str) -> list[str]:
    """Print the target's state; refuse a target Alembic cannot upgrade safely."""
    state = target_state(target_url)
    if state["has_app_tables"] and state["revision"] is None:
        raise SystemExit("Target has tables but no alembic_version row: upgrade would "
                         "try to recreate them. Stamp it first (docs/RELEASE.md).")
    pending = pending_revisions(cfg, state["revision"])
    print(f"target revision: {state['revision'] or '(empty database)'}; "
          f"pending migrations: {', '.join(pending) or 'none'}")
    print("target rows now: " + ", ".join(
        f"{t}={state[t] if state[t] is not None else '(no table)'}" for t in REPLACED_TABLES))
    return pending


def read_segments(src_engine) -> list[dict]:
    """Measured pieces AND their bounded unmeasured rivals for public routeQuality.
    Returns insertable dicts ([] if never built); do not filter null scores.
    """
    if not inspect(src_engine).has_table(RoadSegment.__tablename__):
        print("WARNING: source has no road_segments table — run the migrations "
              "and scripts/build_segments.py; publishing 0 segments")
        return []
    with Session(src_engine) as src:
        rows = src.execute(
            select(*[getattr(RoadSegment, c) for c in SEGMENT_COLUMNS])
        ).all()
    if not rows:
        print("WARNING: source road_segments is empty — run "
              "scripts/build_segments.py; publishing 0 segments")
    # geom travels as a geoalchemy2 WKBElement (with its SRID) and is bound
    # back through ST_GeomFromEWKB on insert.
    return [dict(zip(SEGMENT_COLUMNS, row)) for row in rows]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true",
                    help="read the source and report what would be published; "
                         "the target (if set) is only read, never written")
    ap.add_argument("--with-kozut", action="store_true",
                    help="also publish the derived Magyar Közút segment columns (or "
                         "PUBLISH_KOZUT=1); default: Közút columns as NULL. Research-access "
                         "codes are never published (managed per environment)")
    args = ap.parse_args()
    with_kozut = kozut_opt_in(args.with_kozut)

    target_url = os.environ.get("PUBLISH_DATABASE_URL")
    if not target_url and not args.dry_run:
        sys.exit("Set PUBLISH_DATABASE_URL to the target (Neon) connection string.")
    source_url = settings.DATABASE_URL
    target_label = target_url.split("@")[-1] if target_url else "(not set)"
    print(f"source: {source_url.split('@')[-1]}  →  target: {target_label}")

    src_engine = create_engine(source_url)

    with Session(src_engine) as src:
        rows = src.execute(
            select(*[getattr(StreetViewImage, c) for c in PUBLIC_COLUMNS])
        ).all()
    print(f"read {len(rows)} rows from source")

    payload = [
        {**dict(zip(PUBLIC_COLUMNS, row)), "image_url": None, "location": None}
        for row in rows
    ]
    segments = read_segments(src_engine)
    with_images = sum(1 for s in segments if s["n_images"])
    n_kozut = sum(1 for s in segments if s["kozut_rqi"] is not None)
    print(f"read {len(segments)} road segments from source "
          f"({with_images} with images, {n_kozut} with Közút measurements)")
    segments = withhold_kozut(segments, with_kozut)
    print("Közút columns: " + ("PUBLISHED (--with-kozut / PUBLISH_KOZUT=1)" if with_kozut
                               else "withheld (published as NULL; opt in with --with-kozut)"))
    print("research-access codes: untouched on the target (managed per environment)")
    if with_kozut:
        local_kozut = kozut_counts(src_engine)
        print("national Közút layer: " + ", ".join(f"{t}={n:,}" for t, n in local_kozut.items()))
        if not local_kozut["kozut.layer"]:
            sys.exit("--with-kozut but the local kozut.layer is empty: run "
                     "scripts/load_kozut.py --derived-only first; nothing was published.")
    else:
        print("national Közút layer: emptied on the target (opt in with --with-kozut)")

    # Never ship a credential (e.g. a Street View Static URL with ?key= in a
    # local image_url). image_url is already dropped; this guards every column.
    leaks = find_secrets(payload) + find_secrets(segments)
    if leaks:
        for row_id, column, kind in leaks[:20]:
            print(f"SECRET in row {row_id} column {column}: {kind}")
        sys.exit(f"Refusing to publish: {len(leaks)} value(s) look like credentials.")

    cfg = alembic_config()
    if target_url:
        cfg.set_main_option("sqlalchemy.url", alembic_url(target_url))
        check_target(cfg, target_url)

    if args.dry_run:
        print(f"DRY RUN: would publish {len(payload)} rows and {len(segments)} "
              f"road segments; target untouched")
        return

    # 1) Ensure the target schema (PostGIS + tables on a fresh DB; no-op after).
    command.upgrade(cfg, "head")

    tgt_engine = create_engine(target_url)

    # 2) Full-replace both target tables in one transaction. Live readers see
    #    the previous publish until COMMIT (see replace_statements).
    with tgt_engine.begin() as conn:
        if with_kozut:
            check_reader_grants(conn)
        for stmt in replace_statements():
            conn.execute(text(stmt))
        for i in range(0, len(payload), BATCH):
            conn.execute(StreetViewImage.__table__.insert(), payload[i : i + BATCH])
        for i in range(0, len(segments), BATCH):
            conn.execute(RoadSegment.__table__.insert(), segments[i : i + BATCH])
        kozut_copied = replace_kozut_tables(src_engine, conn, with_kozut)

    print("Közút layer on target: " + ", ".join(f"{t}={n:,}" for t, n in kozut_copied.items()))
    print(f"published {len(payload)} rows (image_url dropped; location derived from lat/lon), "
          f"{len(segments)} road segments")


if __name__ == "__main__":
    main()
