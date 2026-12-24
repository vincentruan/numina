import json
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from apps.backend.app.database import Base, UTCDateTime
from apps.backend.app.utils.snowflake import next_id


class StatementImportPreference(Base):
    """Per-family opt-in and privacy-agreement consent for statement import.

    One row per family. Collection runs only while the feature is enabled,
    consent was recorded against the current agreement version, and it has
    not been revoked.
    """

    __tablename__ = "statement_import_preference"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    consent_version: Mapped[str | None] = mapped_column(String(20), nullable=True)
    consented_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    consented_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (UniqueConstraint("family_id", name="uq_statement_pref_family"),)


class StatementIsolationReview(Base):
    """A statement that failed the balance invariant, held for review.

    Only non-identifying balance deltas are kept here. Raw statement text
    and transaction rows are deliberately excluded: downloaded statement
    files are never retained, and this table must not become a second copy.
    """

    __tablename__ = "statement_isolation_reviews"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source_filename: Mapped[str] = mapped_column(String(500), nullable=False)
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    bank: Mapped[str | None] = mapped_column(String(64), nullable=True)
    statement_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    opening_balance: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 2), nullable=True
    )
    closing_balance: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 2), nullable=True
    )
    computed_balance: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 2), nullable=True
    )
    diagnostic: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open")
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now()
    )

    __table_args__ = (
        Index("ix_statement_isolation_family_created", "family_id", "created_at"),
    )

    # --- JSON helper (diagnostic is Text, not a native JSON column) ---

    def get_diagnostic(self) -> dict | None:
        """Parse the non-identifying balance delta blob, or None if unusable."""
        if not self.diagnostic:
            return None
        try:
            parsed = json.loads(self.diagnostic)
        except (json.JSONDecodeError, TypeError):
            return None
        return parsed if isinstance(parsed, dict) else None
