"""Hash-only ledger for email-sourced statement attachments.

This is the only durable record of a downloaded statement file. It stores the
file name and its SHA-256 together with the minimum routing/provenance fields:

* ``source_filename`` — the attachment's file name
* ``file_hash_sha256`` — SHA-256 hex digest of the attachment bytes
* ``mime`` — the attachment's MIME type
* ``imap_uidvalidity`` / ``imap_uid`` — the mailbox coordinates it came from
* ``consent_version`` — the privacy-agreement version in force when it was processed

There is deliberately no content, body, text, or transaction column: the
attachment is destroyed after processing and never persisted. ``UNIQUE`` on
``(family_id, file_hash_sha256)`` is the per-family dedup gate.
"""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from packages.core.snowflake import next_id
from packages.db.session import Base, UTCDateTime


class StatementHashLedger(Base):
    """One processed statement attachment, reduced to filename + hash + provenance."""

    __tablename__ = "statement_hash_ledger"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("families.id"), nullable=False
    )
    source_filename: Mapped[str] = mapped_column(String(500), nullable=False)
    file_hash_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    mime: Mapped[str] = mapped_column(String(100), nullable=False)
    imap_uidvalidity: Mapped[int] = mapped_column(Integer, nullable=False)
    imap_uid: Mapped[int] = mapped_column(BigInteger, nullable=False)
    consent_version: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "family_id",
            "file_hash_sha256",
            name="uq_statement_hash_ledger_family_sha",
        ),
        Index(
            "ix_statement_hash_ledger_family_created",
            "family_id",
            "created_at",
        ),
    )
