"""Tests for the deny-by-default privacy gate.

Parsing must refuse unless the feature is explicitly enabled *and* the privacy
agreement has been accepted. An absent gate is refusal, never permission.
"""

import pytest

from apps.backend.app.services.bank_statement.errors import PrivacyGateError
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import interpret
from tests.backend.services.bank_statement_conftest import CSV_BYTES, make_config


class TestGateConstruction:
    def test_enable_requires_consent_to_be_granted(self):
        with pytest.raises(PrivacyGateError, match="privacy agreement"):
            PrivacyGate.enable(consent_granted=False)

    def test_enable_produces_an_open_gate_when_consent_granted(self):
        gate = PrivacyGate.enable(consent_granted=True)

        gate.require_open()
        assert gate.enabled
        assert gate.consent_granted

    def test_a_closed_gate_is_refused(self):
        with pytest.raises(PrivacyGateError, match="not enabled"):
            PrivacyGate(enabled=False, consent_granted=True).require_open()

    def test_gate_without_consent_is_refused(self):
        with pytest.raises(PrivacyGateError, match="privacy agreement"):
            PrivacyGate(enabled=True, consent_granted=False).require_open()


class TestInterpretRefusesWithoutGate:
    def test_absent_gate_refuses_and_parses_nothing(self):
        with pytest.raises(PrivacyGateError, match="not enabled"):
            interpret(CSV_BYTES, make_config())

    def test_closed_gate_refuses(self):
        with pytest.raises(PrivacyGateError):
            interpret(
                CSV_BYTES,
                make_config(),
                gate=PrivacyGate(enabled=False, consent_granted=False),
            )

    def test_gate_without_consent_refuses(self):
        with pytest.raises(PrivacyGateError, match="privacy agreement"):
            interpret(
                CSV_BYTES,
                make_config(),
                gate=PrivacyGate(enabled=True, consent_granted=False),
            )

    def test_refusal_has_no_parsed_artifact(self):
        with pytest.raises(PrivacyGateError) as exc_info:
            interpret(CSV_BYTES, make_config())

        assert exc_info.value.reason
        assert not hasattr(exc_info.value, "transactions")

    def test_open_gate_permits_parsing(self):
        statement = interpret(
            CSV_BYTES, make_config(), gate=PrivacyGate.enable(consent_granted=True)
        )

        assert statement.source.row_count == 1
