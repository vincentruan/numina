import json
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Date,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from apps.backend.app.constants.statement_tags import extract_cost_tag_entries
from apps.backend.app.database import Base, UTCDateTime
from apps.backend.app.utils.snowflake import next_id


class StatementTransaction(Base):
    """Family-scoped bank-statement transaction ledger.

    The same transaction imported again — from a second statement, or the
    same statement imported twice — collapses onto one row because
    ``UNIQUE(family_id, fingerprint)`` is enforced by the database, not by
    application-level checks.

    ``amount`` is signed: positive is money in, negative is money out.
    ``cost_tag`` holds a JSON array of 0–3 structured cost-tag entries
    (``{"tag", "priority", "confidence"}``) or, for legacy rows, plain
    verbatim labels; ``cost_tag_scores`` holds the soft-score vector JSON
    object (the three verbatim labels → 0–1). Both are Text for
    SQLite/PostgreSQL portability (same pattern as
    ``DraftImport.parsed_items``).
    """

    __tablename__ = "statement_transactions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, default=next_id)
    family_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    draft_import_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    bank: Mapped[str] = mapped_column(String(64), nullable=False)
    posting_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="CNY")
    counterparty: Mapped[str] = mapped_column(String(200), nullable=False)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    cost_tag: Mapped[str | None] = mapped_column(Text, nullable=True)
    cost_tag_scores: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "family_id", "fingerprint", name="uq_statement_tx_family_fingerprint"
        ),
        Index("ix_statement_tx_family_date", "family_id", "posting_date"),
    )

    # --- JSON helpers (cost_tag is Text, not a native JSON column) ---

    def get_cost_tag_items(self) -> list[dict]:
        """Read structured entries, keeping legacy plain-label entries as-is.

        Legacy rows (a JSON array of strings) come back as ``{"tag": label}``
        with no priority/confidence; structured rows come back as-is.
        """
        if not self.cost_tag:
            return []
        try:
            values = json.loads(self.cost_tag)
        except (json.JSONDecodeError, TypeError):
            return []
        return extract_cost_tag_entries(values)

    def get_cost_tags(self) -> list[str]:
        """Return the tag labels (compatible with legacy string-array rows)."""
        return [
            item["tag"]
            for item in self.get_cost_tag_items()
            if isinstance(item.get("tag"), str)
        ]

    def get_cost_tag_scores(self) -> dict[str, float]:
        if not self.cost_tag_scores:
            return {}
        try:
            values = json.loads(self.cost_tag_scores)
        except (json.JSONDecodeError, TypeError):
            return {}
        if not isinstance(values, dict):
            return {}
        return {
            key: float(value)
            for key, value in values.items()
            if isinstance(key, str)
            and isinstance(value, (int, float))
            and not isinstance(value, bool)
        }
