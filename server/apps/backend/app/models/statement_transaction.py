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

from apps.backend.app.database import Base, UTCDateTime
from apps.backend.app.utils.snowflake import next_id


class StatementTransaction(Base):
    """Family-scoped bank-statement transaction ledger.

    The same transaction imported again — from a second statement, or the
    same statement imported twice — collapses onto one row because
    ``UNIQUE(family_id, fingerprint)`` is enforced by the database, not by
    application-level checks.

    ``amount`` is signed: positive is money in, negative is money out.
    ``cost_tag`` holds a JSON array of 0–3 verbatim cost labels, stored as
    Text for SQLite/PostgreSQL portability (same pattern as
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

    def get_cost_tags(self) -> list[str]:
        if not self.cost_tag:
            return []
        try:
            values = json.loads(self.cost_tag)
        except (json.JSONDecodeError, TypeError):
            return []
        return values if isinstance(values, list) else []

    def set_cost_tags(self, values: list[str]) -> None:
        self.cost_tag = json.dumps(values, ensure_ascii=False)
