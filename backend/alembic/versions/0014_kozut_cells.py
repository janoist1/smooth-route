"""Precomputed Magyar Közút grid cells for the zoomed-out admin layer.

Revision ID: 0014
Revises: 0013
"""
import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Derived from kozut.meres by scripts/load_kozut.py (one row per fine
    # cell; coarser zooms are exact unions of these). Empty on Neon.
    op.execute("CREATE SCHEMA IF NOT EXISTS kozut")
    op.create_table(
        "meres_cells",
        sa.Column("i", sa.Integer(), nullable=False),  # floor(lat / base cell)
        sa.Column("j", sa.Integer(), nullable=False),  # floor(lng / base cell)
        sa.Column("iri_len", sa.Float(), nullable=False),  # sum(IRI × length m)
        sa.Column("len_m", sa.Float(), nullable=False),  # sum(length m)
        sa.PrimaryKeyConstraint("i", "j"),
        schema="kozut",
    )


def downgrade() -> None:
    op.drop_table("meres_cells", schema="kozut")
