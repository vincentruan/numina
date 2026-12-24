"""Consent lease, statement-record, and append-only consent audit models.

A consent lease is the privacy gate for email bank-statement import. It binds
the agreement version the user accepted to a per-lease Fernet wrapping key.
Revoking (or expiring) a lease deletes that key, which makes the wrapped
read-only OAuth token unrecoverable — the cryptographic shred.

Invariants:

* ``consent_leases`` holds at most one ``active`` row per family (partial
  unique index), so "the active lease" is never ambiguous.
* ``consent_statement_records`` stores only a filename and a SHA-256 digest;
  no attachment body, parsed text, or content column exists.
* ``consent_audit_events`` is append-only: no update or delete path.
"""

from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from packages.core.snowflake import next_id
from packages.db.session import Base, UTCDateTime

# The three expense-cost tags are a product promise: they must appear verbatim.
# This tuple is the single source of truth; the domain layer re-exports it.
COST_TAGS: tuple[str, ...] = (
    "生存成本：体面活着的底线",
    "投资成本：未来能变现的种子",
    "浪费成本：为情绪买单",
)
_COST_TAG_CHECK = "cost_tag IN (" + ", ".join(f"'{tag}'" for tag in COST_TAGS) + ")"


class ConsentLeaseStatus(StrEnum):
    """Lifecycle state of a consent lease."""

    ACTIVE = "active"
    EXPIRED = "expired"
    REVOKED = "revoked"


class ConsentLease(Base):
    """A revocable, expiring consent lease for mailbox bill import."""

    __tablename__ = "consent_leases"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("families.id"), nullable=False
    )
    # The adult who granted consent. Kept for the audit trail and for a future
    # move to per-user consent subjects.
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    agreement_version: Mapped[str] = mapped_column(String(50), nullable=False)
    # SHA-256 (hex) of the exact agreement text the user accepted.
    agreement_text_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    # JSON: {"mailbox_source": [...], "data_categories": [...]}
    scope_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=ConsentLeaseStatus.ACTIVE,
        server_default=ConsentLeaseStatus.ACTIVE,
    )
    # Per-lease Fernet key, itself wrapped under CONSENT_KEK. NULL after the
    # lease is revoked or expired: that deletion is the shred.
    wrapped_key_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Read-only OAuth token wrapped with the per-lease key.
    wrapped_token: Mapped[str] = mapped_column(Text, nullable=False)
    read_only_scope: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        Index("ix_consent_leases_family_status", "family_id", "status"),
        # Partial unique index: at most one active lease per family.
        Index(
            "uq_consent_leases_family_active",
            "family_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
            sqlite_where=text("status = 'active'"),
        ),
    )


class ConsentStatementRecord(Base):
    """A processed statement attachment, reduced to filename + SHA-256.

    Deliberately has no content/body/parsed_text column: the attachment itself
    is destroyed after processing and never persisted.
    """

    __tablename__ = "consent_statement_records"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("families.id"), nullable=False
    )
    lease_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("consent_leases.id"), nullable=False
    )
    source_filename: Mapped[str] = mapped_column(String(500), nullable=False)
    file_hash_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    cost_tag: Mapped[str] = mapped_column(String(64), nullable=False)
    processed_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now()
    )
    destroyed_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)

    __table_args__ = (
        Index("ix_consent_statement_records_family", "family_id", "processed_at"),
        CheckConstraint(
            _COST_TAG_CHECK,
            name="ck_consent_statement_records_cost_tag",
        ),
    )


class ConsentAuditEvent(Base):
    """Append-only consent audit event.

    This table is the single authoritative audit sink for consent grant,
    revoke, expiry, and statement-processing events. It has no update or delete
    path and is never touched by the security-audit retention purge.
    """

    __tablename__ = "consent_audit_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("families.id"), nullable=False
    )
    user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    lease_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    agreement_version: Mapped[str | None] = mapped_column(String(50), nullable=True)
    agreement_text_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    scope_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now(), index=True
    )

    __table_args__ = (
        Index("ix_consent_audit_events_family", "family_id", "occurred_at"),
    )
