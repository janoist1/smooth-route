"""Store matched Magyar Közút measurements on road segments.

Revision ID: 0013
Revises: 0012
"""
import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


CONSTRAINT = "ck_road_segments_kozut_coverage"


def upgrade() -> None:
    # road_segments is read live on Neon: fail fast instead of queueing every
    # route read behind our ACCESS EXCLUSIVE lock (a retry is harmless).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("road_segments", sa.Column("kozut_iri", sa.Float(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_rut_mm", sa.Float(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_rqi", sa.Integer(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_measured_on", sa.Date(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_coverage", sa.Float(), nullable=True))
    # NOT VALID: no table scan under the exclusive lock. VALIDATE then runs in
    # its own transaction (autocommit) under a SHARE UPDATE EXCLUSIVE lock,
    # which does not block reads or writes.
    op.execute(f"ALTER TABLE road_segments ADD CONSTRAINT {CONSTRAINT} "
               "CHECK (kozut_coverage BETWEEN 0 AND 1) NOT VALID")
    with op.get_context().autocommit_block():
        op.execute(f"ALTER TABLE road_segments VALIDATE CONSTRAINT {CONSTRAINT}")


def downgrade() -> None:
    op.drop_constraint(CONSTRAINT, "road_segments", type_="check")
    for column in ("kozut_coverage", "kozut_measured_on", "kozut_rqi", "kozut_rut_mm", "kozut_iri"):
        op.drop_column("road_segments", column)
