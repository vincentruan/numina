"""Golden statement fixtures for offline verification.

Wave A never connects to a mailbox. These synthetic statements stand in for
a downloaded bank statement so the balance gate, staging, and dedup paths
can be exercised without touching a real inbox.

No fixture writes a file anywhere: the collection boundary is the in-memory
dict, so there is nothing on disk to retain or destroy.
"""

from datetime import date
from decimal import Decimal

_FILE_HASH = "9f2c" * 16  # 64 hex chars, stands in for sha256(file bytes)


def _transaction(day: int, amount: str, counterparty: str) -> dict:
    return {
        "posting_date": date(2026, 11, day),
        "amount": Decimal(amount),
        "counterparty": counterparty,
        "currency": "CNY",
        "notes": None,
    }


def golden_balanced_statement() -> dict:
    """Opening + sum(amounts) == closing, so the gate passes."""
    return {
        "source_filename": "cmb-credit-card-2026-11.pdf",
        "file_hash": _FILE_HASH,
        "bank": "招商银行",
        "statement_date": date(2026, 11, 30),
        "opening_balance": Decimal("0.00"),
        "closing_balance": Decimal("-128.40"),
        "transactions": [
            _transaction(3, "-58.40", "星巴克咖啡"),
            _transaction(12, "-70.00", "美团外卖"),
        ],
    }


def golden_unbalanced_statement() -> dict:
    """Same rows, but closing does not reconcile — must go to isolation."""
    statement = golden_balanced_statement()
    statement["source_filename"] = "cmb-credit-card-2026-12.pdf"
    statement["closing_balance"] = Decimal("-100.00")
    return statement
