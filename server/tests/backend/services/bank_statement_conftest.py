"""Shared helpers for bank statement unit tests and the fixture builder."""

from __future__ import annotations

from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.registry import BankAdapterConfig

OPEN_GATE = PrivacyGate.enable(consent_granted=True)
CSV_BYTES = b"Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"
ROUTER_CSV_BYTES = b"Transaction Date,Amount,Description\n2026-01-02,-12.50,Coffee\n"

# Fixture file -> the synthetic bank declaration that owns it. The builder
# script imports this map so adding a fixture touches one place.
FIXTURE_BANKS: dict[str, str] = {
    "sample_bank.csv": "sample_bank",
    "sample_bank.pdf": "sample_bank",
    "sample_xlsx_bank.xlsx": "sample_xlsx_bank",
    "sample_zip_bank.zip": "sample_zip_bank",
    "sample_pdf_twin_a.pdf": "sample_pdf_twin_a",
    "sample_pdf_twin_b.pdf": "sample_pdf_twin_b",
}


def config_dict(**overrides) -> dict:
    """Return a valid raw declaration mapping, suitable for YAML/config tests."""
    base = {
        "bank_id": "sample_bank",
        "display_name": "Sample Bank",
        "from_pattern": r"^statements@sample\.bank$",
        "subject_pattern": "Statement",
        "column_mapping": {
            "date": "Transaction Date",
            "amount": "Amount",
            "counterparty": "Description",
        },
        "date_format": "%Y-%m-%d",
        "number_format": {"decimal_separator": ".", "thousands_separator": ","},
        "zip_nesting": 0,
        "ocr": {"enabled": False},
        "content_formats": ["pdf_table", "csv"],
        "magic_signatures": ["%PDF-", "csv"],
    }
    base.update(overrides)
    return base


def make_config(**overrides) -> BankAdapterConfig:
    """Build a validated CSV/PDF declaration; overrides replace individual fields."""
    return BankAdapterConfig.model_validate(config_dict(**overrides))


def baseline_entry(statement) -> dict:
    """Serialise a parsed statement into the golden-baseline shape."""
    return {
        "bank_id": statement.source.bank_id,
        "transactions": [
            {
                "date": transaction.date.isoformat(),
                "amount": str(transaction.amount),
                "counterparty": transaction.counterparty,
            }
            for transaction in statement.transactions
        ],
    }
