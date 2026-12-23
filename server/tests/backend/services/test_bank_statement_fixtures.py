"""Golden fixture tests: each supported bank parses to its recorded baseline.

Every fixture is synthetic. These tests are the regression guardrail for the
declarative registry: if a declaration or an extractor changes, the recorded
baseline for that bank fails loudly.
"""

import json
from pathlib import Path

import pytest

from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import interpret
from apps.backend.app.services.bank_statement.registry import (
    BankAdapterConfig,
    default_registry_dir,
    load_registry,
)

FIXTURES = Path(__file__).parent.parent / "fixtures" / "bank_statements"
EXPECTED = json.loads((FIXTURES / "expected.json").read_text(encoding="utf-8"))

# Fixture file -> the synthetic bank declaration that owns it.
FIXTURE_BANKS = {
    "sample_bank.csv": "sample_bank",
    "sample_bank.pdf": "sample_bank",
    "sample_xlsx_bank.xlsx": "sample_xlsx_bank",
    "sample_zip_bank.zip": "sample_zip_bank",
    "sample_pdf_twin_a.pdf": "sample_pdf_twin_a",
    "sample_pdf_twin_b.pdf": "sample_pdf_twin_b",
}


OPEN_GATE = PrivacyGate.enable(consent_granted=True)


def _registry() -> dict[str, BankAdapterConfig]:
    return {config.bank_id: config for config in load_registry(default_registry_dir())}


@pytest.mark.parametrize("fixture_name", sorted(FIXTURE_BANKS))
def test_fixture_matches_golden_baseline(fixture_name: str):
    config = _registry()[FIXTURE_BANKS[fixture_name]]
    statement = interpret(
        (FIXTURES / fixture_name).read_bytes(), config, gate=OPEN_GATE
    )

    actual = {
        "bank_id": statement.bank_id,
        "transactions": [
            {
                "date": transaction.date.isoformat(),
                "amount": str(transaction.amount),
                "counterparty": transaction.counterparty,
            }
            for transaction in statement.transactions
        ],
    }

    assert actual == EXPECTED[fixture_name]


def test_every_declared_bank_has_a_fixture():
    """A bank may only ship once its golden fixture exists."""
    fixture_banks = set(FIXTURE_BANKS.values())

    declared = {config.bank_id for config in load_registry(default_registry_dir())}

    assert declared <= fixture_banks


def test_registry_loads_bundled_declarations():
    configs = load_registry(default_registry_dir())

    assert {config.bank_id for config in configs} == {
        "sample_bank",
        "sample_zip_bank",
        "sample_xlsx_bank",
        "sample_pdf_twin_a",
        "sample_pdf_twin_b",
    }
