"""Personal research-access codes for the Magyar Közút data.

Revision ID: 0015
Revises: 0014
"""
import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Only a SHA-256 of each code is stored (codes are >= 192-bit random, so a
    # fast hash is enough). label = participant name, local only: publish.py
    # sends NULL to Neon. See docs/SECURITY.md (research access codes).
    op.create_table(
        "research_access",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("label", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column("revoked_at", sa.DateTime(), nullable=True),
        sa.Column("last_seen_at", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("research_access")
