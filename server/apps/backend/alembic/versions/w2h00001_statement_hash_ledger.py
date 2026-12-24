"""add hash-only statement ledger (and merge consent/statement heads)

Revision ID: w2h00001
Revises: g3c00001, st0103txled0
Create Date: 2026-12-24

Adds ``statement_hash_ledger``: the only durable record of a downloaded
email statement attachment — filename, SHA-256, MIME, IMAP uidvalidity/uid,
and consent version — deduplicated per family by UNIQUE(family_id, sha256).
No attachment content or parsed text is stored.

This revision is also the merge point for the two heads introduced by the
consent-lease and statement-ledger migrations, so ``alembic upgrade head``
resolves to a single head again.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "w2h00001"
down_revision: tuple[str, ...] = ("g3c00001", "st0103txled0")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    if not bind.dialect.has_table(bind, "statement_hash_ledger"):
        op.create_table(
            "statement_hash_ledger",
            sa.Column("id", sa.BigInteger(), primary_key=True),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column("source_filename", sa.String(500), nullable=False),
            sa.Column("file_hash_sha256", sa.String(64), nullable=False),
            sa.Column("mime", sa.String(100), nullable=False),
            sa.Column("imap_uidvalidity", sa.Integer(), nullable=False),
            sa.Column("imap_uid", sa.BigInteger(), nullable=False),
            sa.Column("consent_version", sa.String(20), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(
                ["family_id"], ["families.id"], name="fk_statement_hash_ledger_family"
            ),
            sa.UniqueConstraint(
                "family_id",
                "file_hash_sha256",
                name="uq_statement_hash_ledger_family_sha",
            ),
        )
        op.create_index(
            "ix_statement_hash_ledger_family_created",
            "statement_hash_ledger",
            ["family_id", "created_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.has_table(bind, "statement_hash_ledger"):
        op.drop_index(
            "ix_statement_hash_ledger_family_created",
            table_name="statement_hash_ledger",
        )
        op.drop_table("statement_hash_ledger")
