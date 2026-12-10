"""Publish local road data to the public (Neon) read-only DB.

Usage (from backend/):
    PUBLISH_DATABASE_URL='postgresql://...neon...' ../.venv/bin/python scripts/publish.py
    ../.venv/bin/python scripts/publish.py --dry-run     # read + report, write nothing
    ... scripts/publish.py --with-kozut   # + Közút columns + research-access hashes
    ... scripts/publish.py --access-only  # only sync research-access hashes (fast)

WARNING: a bare publish (no --with-kozut) nulls the Közút columns and EMPTIES
research_access on the target: every invite stops working. Once research
access is live, always publish with --with-kozut (docs/RELEASE.md).
READONLY_DB_ROLES (default web_ro) names the public site's DB role(s); a
research-enabled publish aborts unless they can read research_access.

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
The source measurements in kozut.meres are never copied. Közút columns and
research-access code hashes are published only with --with-kozut; without it
the columns go as NULL and the target's research_access is emptied.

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

# Research-access codes (docs/SECURITY.md): only active codes, only their
# hashes. The participant name (label) and usage times stay local. Neon holds
# codes exactly when it holds Közút data: --with-kozut ships them, a publish
# without it empties the table, --access-only syncs just this table.
ACCESS_TABLE = ResearchAccess.__tablename__
ACCESS_PUBLISHED_COLUMNS = ("id", "code_hash", "created_at")


# One advisory-lock key for every publish that writes the target: a full
# publish and --access-only must not interleave, or a full publish holding an
# older snapshot could re-activate a code a concurrent --access-only revoked.
# Taken inside the write transaction, held until COMMIT; the source codes are
# read only after it is granted.
PUBLISH_LOCK_KEY = 0x5A_4B_50_42  # "ZKPB"


def lock_target(conn) -> None:
    conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": PUBLISH_LOCK_KEY})


def read_access(src_engine) -> list[dict]:
    """Active code hashes from the source. A source without the table is an
    error, never "zero codes": syncing [] would erase every live invite."""
    if not inspect(src_engine).has_table(ACCESS_TABLE):
        raise SystemExit(f"Source has no {ACCESS_TABLE} table (local DB not at "
                         "migration 0015?): refusing to sync research access. Run "
                         "`alembic upgrade head` locally first.")
    with Session(src_engine) as src:
        rows = src.execute(
            select(ResearchAccess.id, ResearchAccess.code_hash, ResearchAccess.created_at)
            .where(ResearchAccess.revoked_at.is_(None))
            .order_by(ResearchAccess.id)
        ).all()
    return access_payload(rows)


def access_payload(rows) -> list[dict]:
    """Rows as published: hash + id + created_at; label/usage never leave."""
    return [
        {**dict(zip(ACCESS_PUBLISHED_COLUMNS, row)), "label": None, "revoked_at": None,
         "last_seen_at": None}
        for row in rows
    ]


def replace_access(conn, rows: list[dict]) -> None:
    conn.execute(text(f"DELETE FROM {ACCESS_TABLE}"))
    if rows:
        conn.execute(ResearchAccess.__table__.insert(), rows)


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
            f"GRANT SELECT ON {ACCESS_TABLE} TO <role>; nothing was written.")


def sync_access_only(target_url: str, src_engine, dry_run: bool) -> None:
    """--access-only: replace just research_access (no migrations, no data),
    under the publish lock; the source is read once the lock is held."""
    engine = create_engine(target_url)
    try:
        if not inspect(engine).has_table(ACCESS_TABLE):
            raise SystemExit(f"Target has no {ACCESS_TABLE} table: run a full "
                             "publish.py --with-kozut first (it applies migration 0015).")
        if dry_run:
            rows = read_access(src_engine)
            print(f"DRY RUN: would sync {len(rows)} active research-access code(s); target untouched")
            return
        with engine.begin() as conn:
            lock_target(conn)
            rows = read_access(src_engine)
            check_reader_grants(conn)
            replace_access(conn, rows)
    finally:
        engine.dispose()
    print(f"synced {len(rows)} active research-access code(s) (hashes only)")

BATCH = 2000

# Tables publish.py full-replaces, in this order, inside one transaction.
REPLACED_TABLES = (StreetViewImage.__tablename__, RoadSegment.__tablename__)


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
                    help="also publish the derived Magyar Közút segment columns and the "
                         "active research-access code hashes (or PUBLISH_KOZUT=1); default: "
                         "Közút columns as NULL and no codes")
    ap.add_argument("--access-only", action="store_true",
                    help="only sync the active research-access code hashes (fast; the target "
                         "must already be at migration 0015+)")
    args = ap.parse_args()
    with_kozut = kozut_opt_in(args.with_kozut)

    target_url = os.environ.get("PUBLISH_DATABASE_URL")
    if not target_url and not args.dry_run:
        sys.exit("Set PUBLISH_DATABASE_URL to the target (Neon) connection string.")
    source_url = settings.DATABASE_URL
    target_label = target_url.split("@")[-1] if target_url else "(not set)"
    print(f"source: {source_url.split('@')[-1]}  →  target: {target_label}")

    src_engine = create_engine(source_url)

    if args.access_only:
        if not target_url:
            print(f"read {len(read_access(src_engine))} active research-access code(s) "
                  "from source; DRY RUN: no target set; nothing synced")
            return
        sync_access_only(target_url, src_engine, args.dry_run)
        return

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
    # Preview only: the codes actually published are re-read under the lock.
    access = read_access(src_engine) if with_kozut else []
    print(f"research-access codes: {len(access)} active hash(es) now (re-read at commit)"
          if with_kozut else "research-access codes: none (target table emptied)")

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
        lock_target(conn)
        # Read the codes only now: a --access-only revoke that committed while
        # we migrated/uploaded is already reflected in the local source.
        access = read_access(src_engine) if with_kozut else []
        if with_kozut:
            check_reader_grants(conn)
        for stmt in replace_statements():
            conn.execute(text(stmt))
        for i in range(0, len(payload), BATCH):
            conn.execute(StreetViewImage.__table__.insert(), payload[i : i + BATCH])
        for i in range(0, len(segments), BATCH):
            conn.execute(RoadSegment.__table__.insert(), segments[i : i + BATCH])
        replace_access(conn, access)

    print(f"published {len(payload)} rows (image_url dropped; location derived from lat/lon), "
          f"{len(segments)} road segments and {len(access)} research-access code(s)")


if __name__ == "__main__":
    main()
