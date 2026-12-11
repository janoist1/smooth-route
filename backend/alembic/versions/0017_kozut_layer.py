"""Compact national Magyar Közút layer (kozut.layer) for research access.

One row per measured 100 m section with only what the map shows: road number,
IRI, rut depth, measurement date and a lightly simplified geometry. Built
locally from kozut.meres by scripts/load_kozut.py; copied to Neon by
publish.py --with-kozut together with kozut.meres_cells. The full source table
(kozut.meres, ~390 MB) stays local.

Revision ID: 0017
Revises: 0016
"""
import os
import re

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def readonly_roles() -> list[str]:
    raw = os.environ.get("READONLY_DB_ROLES", "web_ro")
    roles = [r.strip() for r in raw.split(",") if r.strip()]
    bad = [r for r in roles if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", r)]
    if bad:
        raise ValueError(f"READONLY_DB_ROLES: invalid role name(s) {bad}")
    return roles


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS kozut")
    op.create_table(
        "layer",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("section", sa.Text(), nullable=False),  # "<region>:<rid>"
        sa.Column("road_number", sa.Text(), nullable=False),
        sa.Column("iri", sa.Float(), nullable=False),  # m/km
        sa.Column("rut_m", sa.Float(), nullable=True),  # metres, as in the source
        sa.Column("measured", sa.Text(), nullable=True),  # YYYYMMDD, newest of the two dates
        sa.Column("geom", Geometry("MULTILINESTRING", srid=4326, spatial_index=False),
                  nullable=False),
        schema="kozut",
    )
    op.execute("CREATE INDEX layer_geom_idx ON kozut.layer USING gist (geom)")
    # The public site reads these two tables (research access only); grant the
    # read-only role(s) explicitly, as for research_access (0015).
    bind = op.get_bind()
    for role in readonly_roles():
        if bind.execute(sa.text("SELECT 1 FROM pg_roles WHERE rolname = :r"), {"r": role}).scalar():
            op.execute(f'GRANT USAGE ON SCHEMA kozut TO "{role}"')
            op.execute(f'GRANT SELECT ON kozut.layer, kozut.meres_cells TO "{role}"')


def downgrade() -> None:
    op.drop_table("layer", schema="kozut")
