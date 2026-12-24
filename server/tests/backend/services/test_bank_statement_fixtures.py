"""Golden fixture tests: each supported bank parses to its recorded baseline.

Every fixture is synthetic. These tests are the regression guardrail for the
declarative registry: if a declaration or an extractor changes, the recorded
baseline for that bank fails loudly.
"""

import json
from decimal import Decimal
from pathlib import Path

import pytest

from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import interpret
from apps.backend.app.services.bank_statement.registry import (
    BankAdapterConfig,
    default_registry_dir,
    load_registry,
)
from tests.backend.services.bank_statement_conftest import FIXTURE_BANKS, baseline_entry

FIXTURES = Path(__file__).parent.parent / "fixtures" / "bank_statements"
EXPECTED = json.loads((FIXTURES / "expected.json").read_text(encoding="utf-8"))


OPEN_GATE = PrivacyGate.enable(consent_granted=True)


def _registry() -> dict[str, BankAdapterConfig]:
    return {config.bank_id: config for config in load_registry(default_registry_dir())}


@pytest.mark.parametrize("fixture_name", sorted(FIXTURE_BANKS))
def test_fixture_matches_golden_baseline(fixture_name: str):
    config = _registry()[FIXTURE_BANKS[fixture_name]]
    statement = interpret(
        (FIXTURES / fixture_name).read_bytes(), config, gate=OPEN_GATE
    )

    assert baseline_entry(statement) == EXPECTED[fixture_name]


def test_sample_bank_fixture_extracts_open_and_close_balances():
    statement = interpret(
        (FIXTURES / "sample_bank.csv").read_bytes(),
        _registry()["sample_bank"],
        gate=OPEN_GATE,
    )

    assert statement.balance is not None
    assert statement.balance.opening_balance == Decimal("1000.00")
    assert statement.balance.closing_balance == Decimal("4147.51")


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


def test_golden_baseline_detects_tampered_expectation():
    """Mutating the recorded baseline makes the regression guardrail fail."""
    name = "sample_bank.csv"
    tampered = dict(EXPECTED)
    entry = dict(tampered[name])
    entry["transactions"] = [
        dict(row, amount="999.99") for row in entry["transactions"]
    ]
    tampered[name] = entry

    statement = interpret(
        (FIXTURES / name).read_bytes(), _registry()[FIXTURE_BANKS[name]], gate=OPEN_GATE
    )

    assert baseline_entry(statement) == EXPECTED[name]
    with pytest.raises(AssertionError):
        assert baseline_entry(statement) == tampered[name]


def test_golden_baseline_detects_changed_fixture_bytes():
    """A changed sample file no longer matches its recorded baseline."""
    name = "sample_bank.csv"
    changed = (FIXTURES / name).read_bytes().replace(b"-12.50", b"-99.99")
    statement = interpret(changed, _registry()[FIXTURE_BANKS[name]], gate=OPEN_GATE)

    assert baseline_entry(statement) != EXPECTED[name]
