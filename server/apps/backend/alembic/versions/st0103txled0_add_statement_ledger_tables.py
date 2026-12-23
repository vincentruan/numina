"""add statement ledger, consent preference, and isolation review tables

Revision ID: st0103txled0
Revises: f2k00002
Create Date: 2026-12-22 23:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "st0103txled0"
down_revision: str | None = "f2k00002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    # --- statement_transactions (fresh-DB guard) ---
    if not bind.dialect.has_table(bind, "statement_transactions"):
        op.create_table(
            "statement_transactions",
            sa.Column("id", sa.BigInteger(), primary_key=True),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column("draft_import_id", sa.BigInteger(), nullable=True),
            sa.Column("bank", sa.String(64), nullable=False),
            sa.Column("posting_date", sa.Date(), nullable=False),
            sa.Column("amount", sa.Numeric(18, 2), nullable=False),
            sa.Column(
                "currency",
                sa.String(10),
                nullable=False,
                server_default="CNY",
            ),
            sa.Column("counterparty", sa.String(200), nullable=False),
            sa.Column("fingerprint", sa.String(64), nullable=False),
            sa.Column("cost_tag", sa.Text(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint(
                "family_id",
                "fingerprint",
                name="uq_statement_tx_family_fingerprint",
            ),
        )
        op.create_index(
            "ix_statement_tx_family_date",
            "statement_transactions",
            ["family_id", "posting_date"],
        )

    # --- statement_import_preference (fresh-DB guard) ---
    if not bind.dialect.has_table(bind, "statement_import_preference"):
        op.create_table(
            "statement_import_preference",
            sa.Column("id", sa.BigInteger(), primary_key=True),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column(
                "enabled",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("FALSE"),
            ),
            sa.Column("consent_version", sa.String(20), nullable=True),
            sa.Column("consented_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("consented_by", sa.BigInteger(), nullable=True),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("family_id", name="uq_statement_pref_family"),
        )

    # --- statement_isolation_reviews (fresh-DB guard) ---
    if not bind.dialect.has_table(bind, "statement_isolation_reviews"):
        op.create_table(
            "statement_isolation_reviews",
            sa.Column("id", sa.BigInteger(), primary_key=True),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column("source_filename", sa.String(500), nullable=False),
            sa.Column("file_hash", sa.String(64), nullable=False),
            sa.Column("bank", sa.String(64), nullable=True),
            sa.Column("statement_date", sa.Date(), nullable=True),
            sa.Column("opening_balance", sa.Numeric(18, 2), nullable=True),
            sa.Column("closing_balance", sa.Numeric(18, 2), nullable=True),
            sa.Column("computed_balance", sa.Numeric(18, 2), nullable=True),
            sa.Column("diagnostic", sa.Text(), nullable=True),
            sa.Column(
                "status",
                sa.String(20),
                nullable=False,
                server_default="open",
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
        )
        op.create_index(
            "ix_statement_isolation_family_created",
            "statement_isolation_reviews",
            ["family_id", "created_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()

    if bind.dialect.has_table(bind, "statement_isolation_reviews"):
        op.drop_index(
            "ix_statement_isolation_family_created",
            table_name="statement_isolation_reviews",
        )
        op.drop_table("statement_isolation_reviews")

    if bind.dialect.has_table(bind, "statement_import_preference"):
        op.drop_table("statement_import_preference")

    if bind.dialect.has_table(bind, "statement_transactions"):
        op.drop_index(
            "ix_statement_tx_family_date",
            table_name="statement_transactions",
        )
        op.drop_table("statement_transactions")
