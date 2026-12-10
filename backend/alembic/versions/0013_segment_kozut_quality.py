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


def upgrade() -> None:
    op.add_column("road_segments", sa.Column("kozut_iri", sa.Float(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_rut_mm", sa.Float(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_rqi", sa.Integer(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_measured_on", sa.Date(), nullable=True))
    op.add_column("road_segments", sa.Column("kozut_coverage", sa.Float(), nullable=True))
    op.create_check_constraint(
        "ck_road_segments_kozut_coverage", "road_segments", "kozut_coverage BETWEEN 0 AND 1",
    )


def downgrade() -> None:
    op.drop_constraint("ck_road_segments_kozut_coverage", "road_segments", type_="check")
    for column in ("kozut_coverage", "kozut_measured_on", "kozut_rqi", "kozut_rut_mm", "kozut_iri"):
        op.drop_column("road_segments", column)
