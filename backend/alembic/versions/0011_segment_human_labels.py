"""Human-checked segment aggregates and the original model estimate.

Revision ID: 0011
Revises: 0010
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: Union[str, None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _columns() -> set[str]:
    insp = sa.inspect(op.get_bind())
    if not insp.has_table("road_segments"):
        return set()
    return {c["name"] for c in insp.get_columns("road_segments")}


def upgrade() -> None:
    cols = _columns()
    if not cols:
        return
    for column in (
        sa.Column("human_checked", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("n_human_labels", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("model_score", sa.Float(), nullable=True),
        sa.Column("model_rqi", sa.Integer(), nullable=True),
    ):
        if column.name not in cols:
            op.add_column("road_segments", column)
    op.execute("UPDATE road_segments SET model_score = score, model_rqi = rqi "
               "WHERE NOT human_checked")


def downgrade() -> None:
    cols = _columns()
    if cols:
        # Restore the model estimate before removing its backup columns.
        op.execute("UPDATE road_segments SET score = model_score, rqi = model_rqi "
                   "WHERE human_checked")
    for name in ("model_rqi", "model_score", "n_human_labels", "human_checked"):
        if name in cols:
            op.drop_column("road_segments", name)
