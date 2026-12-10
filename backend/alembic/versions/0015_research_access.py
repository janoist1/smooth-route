"""Personal research-access codes for the Magyar Közút data.

Revision ID: 0015
Revises: 0014
"""
import os
import re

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
    # The public site's read-only role must read this table, or every invite
    # is refused. Default privileges usually cover new tables, but only for
    # the role that ran ALTER DEFAULT PRIVILEGES; grant explicitly to each
    # existing read-only role (READONLY_DB_ROLES, comma-separated, default
    # web_ro). publish.py then verifies the grant and aborts if it is missing.
    for role in readonly_roles():
        exists = op.get_bind().execute(
            sa.text("SELECT 1 FROM pg_roles WHERE rolname = :r"), {"r": role}).scalar()
        if exists:
            op.execute(f'GRANT SELECT ON research_access TO "{role}"')


def readonly_roles() -> list[str]:
    raw = os.environ.get("READONLY_DB_ROLES", "web_ro")
    roles = [r.strip() for r in raw.split(",") if r.strip()]
    bad = [r for r in roles if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", r)]
    if bad:
        raise ValueError(f"READONLY_DB_ROLES: invalid role name(s) {bad}")
    return roles


def downgrade() -> None:
    op.drop_table("research_access")
