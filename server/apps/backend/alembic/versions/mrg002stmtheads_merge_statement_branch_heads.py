"""merge statement import branch heads

Revision ID: mrg002stmtheads
Revises: ct0104ctag0, w2h00001
Create Date: 2026-12-25

ct0104ctag0 (cost tags, PR #266) and w2h00001 (hash-only zero-disk ledger,
PR #264) both descend from ("g3c00001", "st0103txled0") because they were
developed in parallel branches. ``alembic upgrade head`` refuses to run with
multiple heads, and migration-based deploys silently skip one branch.

No DDL: this revision only reconnects the graph.
"""
from collections.abc import Sequence

revision: str = "mrg002stmtheads"
down_revision: tuple[str, ...] = ("ct0104ctag0", "w2h00001")  # type: ignore[assignment]
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
