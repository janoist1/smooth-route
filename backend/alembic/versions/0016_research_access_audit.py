"""Who issued / revoked each research-access code (admin UI audit trail).

Revision ID: 0016
Revises: 0015
"""
import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("research_access", sa.Column("created_by", sa.Text(), nullable=True))
    op.add_column("research_access", sa.Column("revoked_by", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("research_access", "revoked_by")
    op.drop_column("research_access", "created_by")
