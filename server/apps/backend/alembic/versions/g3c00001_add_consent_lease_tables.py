"""add consent lease, statement record, and consent audit tables

Revision ID: g3c00001
Revises: f2k00002
Create Date: 2026-12-22

Adds the consent-lease privacy gate for email bill import:

- consent_leases: per-family revocable/expiring lease holding the agreement
  hash and a per-lease Fernet key wrapped under CONSENT_KEK. Revoking or
  expiring the lease nulls the wrapped key, shredding the OAuth token.
- consent_statement_records: filename + SHA-256 only (no attachment content).
- consent_audit_events: append-only audit sink for consent events.

Each table is created only when absent so the fresh-DB bootstrap path and an
upgraded database converge on the same schema.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "g3c00001"
down_revision: str | None = "f2k00002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    # -- consent_leases --
    if not bind.dialect.has_table(bind, "consent_leases"):
        op.create_table(
            "consent_leases",
            sa.Column("id", sa.BigInteger(), nullable=False),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column("user_id", sa.BigInteger(), nullable=False),
            sa.Column("agreement_version", sa.String(50), nullable=False),
            sa.Column("agreement_text_hash", sa.String(64), nullable=False),
            sa.Column("scope_json", sa.Text(), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("status", sa.String(20), nullable=False, server_default="active"),
            sa.Column("wrapped_key_ciphertext", sa.Text(), nullable=True),
            sa.Column("wrapped_token", sa.Text(), nullable=False),
            sa.Column(
                "read_only_scope",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("true"),
            ),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.ForeignKeyConstraint(["family_id"], ["families.id"]),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(
            "ix_consent_leases_family_status", "consent_leases", ["family_id", "status"]
        )
        # At most one active lease per family.
        op.create_index(
            "uq_consent_leases_family_active",
            "consent_leases",
            ["family_id"],
            unique=True,
            postgresql_where=sa.text("status = 'active'"),
            sqlite_where=sa.text("status = 'active'"),
        )

    # -- consent_statement_records --
    if not bind.dialect.has_table(bind, "consent_statement_records"):
        op.create_table(
            "consent_statement_records",
            sa.Column("id", sa.BigInteger(), nullable=False),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column("lease_id", sa.BigInteger(), nullable=False),
            sa.Column("source_filename", sa.String(500), nullable=False),
            sa.Column("file_hash_sha256", sa.String(64), nullable=False),
            sa.Column("cost_tag", sa.String(64), nullable=False),
            sa.Column(
                "processed_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column("destroyed_at", sa.DateTime(timezone=True), nullable=True),
            sa.ForeignKeyConstraint(["family_id"], ["families.id"]),
            sa.ForeignKeyConstraint(["lease_id"], ["consent_leases.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.CheckConstraint(
                "cost_tag IN ("
                "'生存成本：体面活着的底线',"
                "'投资成本：未来能变现的种子',"
                "'浪费成本：为情绪买单'"
                ")",
                name="ck_consent_statement_records_cost_tag",
            ),
        )
        op.create_index(
            "ix_consent_statement_records_family",
            "consent_statement_records",
            ["family_id", "processed_at"],
        )

    # -- consent_audit_events (append-only) --
    if not bind.dialect.has_table(bind, "consent_audit_events"):
        op.create_table(
            "consent_audit_events",
            sa.Column("id", sa.BigInteger(), nullable=False),
            sa.Column("family_id", sa.BigInteger(), nullable=False),
            sa.Column("user_id", sa.BigInteger(), nullable=True),
            sa.Column("lease_id", sa.BigInteger(), nullable=True),
            sa.Column("event_type", sa.String(64), nullable=False),
            sa.Column("agreement_version", sa.String(50), nullable=True),
            sa.Column("agreement_text_hash", sa.String(64), nullable=True),
            sa.Column("scope_json", sa.Text(), nullable=True),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "occurred_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.ForeignKeyConstraint(["family_id"], ["families.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(
            "ix_consent_audit_events_occurred_at",
            "consent_audit_events",
            ["occurred_at"],
        )
        op.create_index(
            "ix_consent_audit_events_family",
            "consent_audit_events",
            ["family_id", "occurred_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    # consent_audit_events is append-only and intentionally retained on rollback.
    for table in ("consent_statement_records", "consent_leases"):
        if bind.dialect.has_table(bind, table):
            op.drop_table(table)
