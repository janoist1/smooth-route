"""Provision the local Magyar Közút pavement measurements table.

Revision ID: 0012
Revises: 0011
"""
import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("meres", schema="kozut"):
        return

    op.execute("CREATE SCHEMA IF NOT EXISTS kozut")
    op.create_table(
        "meres",
        sa.Column("region", sa.Text(), nullable=False),
        sa.Column("rid", sa.Integer(), nullable=False),
        sa.Column("kszam", sa.Text()),
        sa.Column("pkod", sa.Integer()),
        sa.Column("kszelv", sa.Text()),
        sa.Column("vszelv", sa.Text()),
        sa.Column("rshossz", sa.Float()),
        sa.Column("irij", sa.Float()),
        sa.Column("nyvertj", sa.Float()),
        sa.Column("rstev", sa.Integer()),
        sa.Column("roadev", sa.Text()),
        sa.Column("geom", Geometry("MULTILINESTRING", srid=4326, spatial_index=False)),
        sa.Column("mid", Geometry("POINT", srid=4326, spatial_index=False)),
        sa.PrimaryKeyConstraint("region", "rid"),
        schema="kozut",
    )
    op.create_index(
        "meres_geom_gix", "meres", ["geom"], schema="kozut", postgresql_using="gist",
    )


def downgrade() -> None:
    # The table can predate Alembic and contains separately imported source
    # data. Older app versions can leave it in place.
    pass
