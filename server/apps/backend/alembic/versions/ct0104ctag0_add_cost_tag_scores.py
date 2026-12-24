"""merge heads and add cost_tag_scores to statement_transactions

Revision ID: ct0104ctag0
Revises: g3c00001, st0103txled0
Create Date: 2026-12-24 14:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from apps.backend.alembic import ddl

# revision identifiers, used by Alembic.
revision: str = "ct0104ctag0"
down_revision: str | Sequence[str] | None = ("g3c00001", "st0103txled0")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    ddl.add_column(
        "statement_transactions",
        sa.Column("cost_tag_scores", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    ddl.drop_column("statement_transactions", "cost_tag_scores")
