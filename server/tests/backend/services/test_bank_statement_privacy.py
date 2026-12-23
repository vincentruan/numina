"""Tests for the privacy invariants Wave A can enforce.

Covers: the record carries only filename and hash, model input is reduced to a
closed allowlist, a resolved password never reaches a log line or a payload,
and parsed results carry no raw statement body.
"""

import dataclasses
import logging

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterExecutionError
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import interpret
from apps.backend.app.services.bank_statement.model_payload import to_model_payload
from apps.backend.app.services.bank_statement.password_resolver import (
    PasswordResolver,
    StaticPasswordResolver,
)
from apps.backend.app.services.bank_statement.record import (
    BankStatementRecord,
    hash_bytes,
)
from apps.backend.app.services.bank_statement.registry import BankAdapterConfig

SENTINEL_PASSWORD = "sentinel-open-password-9f3a"


OPEN_GATE = PrivacyGate.enable(consent_granted=True)


def _config(**overrides) -> BankAdapterConfig:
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
        "content_formats": ["csv"],
        "magic_signatures": ["csv"],
    }
    base.update(overrides)
    return BankAdapterConfig.model_validate(base)


def _csv(text: str) -> bytes:
    return text.encode("utf-8")


class TestBankStatementRecord:
    def test_record_holds_only_filename_and_hash(self):
        record = BankStatementRecord(
            source_filename="january.pdf", sha256=hash_bytes(b"abc")
        )

        assert {field.name for field in dataclasses.fields(record)} == {
            "source_filename",
            "sha256",
        }

    def test_hash_is_stable_and_discriminating(self):
        assert hash_bytes(b"abc") == hash_bytes(b"abc")
        assert hash_bytes(b"abc") != hash_bytes(b"abd")
        assert len(hash_bytes(b"abc")) == 64

    def test_record_cannot_be_built_without_a_hash(self):
        with pytest.raises(TypeError):
            BankStatementRecord(source_filename="january.pdf")  # type: ignore[call-arg]


class TestModelPayload:
    def test_payload_contains_only_allowlisted_fields(self):
        statement = interpret(
            _csv(
                "Transaction Date,Amount,Description\n2026-01-02,-12.50,Coffee Shop\n"
            ),
            _config(),
            gate=OPEN_GATE,
        )

        payload = to_model_payload(statement.transactions)

        assert payload["transactions"] == [
            {"date": "2026-01-02", "amount": "-12.50", "counterparty": "Coffee Shop"}
        ]

    def test_payload_drops_free_text_context(self):
        statement = interpret(
            _csv(
                "Transaction Date,Amount,Description\n2026-01-02,-12.50,Coffee Shop\n"
            ),
            _config(),
            gate=OPEN_GATE,
        )
        context = {
            "statement_body": "FULL RAW STATEMENT TEXT",
            "account_number": "1234567890",
            "notes": "free text that must not travel",
            "currency": "CNY",
        }

        payload = to_model_payload(statement.transactions, context)

        assert payload["currency"] == "CNY"
        assert "statement_body" not in payload
        assert "account_number" not in payload
        assert "notes" not in payload
        assert "FULL RAW STATEMENT TEXT" not in repr(payload)

    def test_payload_omits_counterparty_when_absent(self):
        statement = interpret(
            _csv("Transaction Date,Amount\n2026-01-02,-12.50\n"),
            _config(column_mapping={"date": "Transaction Date", "amount": "Amount"}),
            gate=OPEN_GATE,
        )

        payload = to_model_payload(statement.transactions)

        assert payload["transactions"] == [{"date": "2026-01-02", "amount": "-12.50"}]


class TestPasswordResolution:
    def test_static_resolver_returns_configured_secret(self):
        resolver = StaticPasswordResolver(
            {("config_crypto", "sample"): SENTINEL_PASSWORD}
        )

        assert resolver.resolve("config_crypto", "sample") == SENTINEL_PASSWORD

    def test_resolver_returns_none_for_unknown_entry(self):
        resolver = StaticPasswordResolver({})

        assert resolver.resolve("config_crypto", "missing") is None

    def test_resolver_satisfies_protocol(self):
        assert isinstance(StaticPasswordResolver({}), PasswordResolver)

    def test_password_failure_names_field_without_echoing_credentials(self, caplog):
        """The failure is locatable by config field and leaks no secret material.

        Wave A ships no decryption engine, so nothing is decrypted here. What
        this proves is that the failing path names the declaration field and
        carries neither the reference key nor anything a resolver could return.
        """
        config = _config(
            password_reference={"store": "config_crypto", "key": SENTINEL_PASSWORD}
        )

        with (
            caplog.at_level(logging.DEBUG),
            pytest.raises(AdapterExecutionError) as exc_info,
        ):
            interpret(
                _csv("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"),
                config,
                gate=OPEN_GATE,
            )

        assert exc_info.value.config_field == "password_reference"
        assert SENTINEL_PASSWORD not in str(exc_info.value)
        assert SENTINEL_PASSWORD not in caplog.text

    def test_sentinel_password_never_reaches_model_payload(self):
        statement = interpret(
            _csv("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"),
            _config(),
            gate=OPEN_GATE,
        )

        payload = to_model_payload(
            statement.transactions,
            {"password_reference": SENTINEL_PASSWORD, "currency": "CNY"},
        )

        assert SENTINEL_PASSWORD not in repr(payload)


class TestNoRawRetention:
    def test_parsed_result_keeps_no_raw_bytes(self):
        raw_line = "2026-01-02,-1.00,RAW-BODY"
        raw = f"Transaction Date,Amount,Description\n{raw_line}\n".encode()

        statement = interpret(raw, _config(), gate=OPEN_GATE)

        # The normalised fields may appear; the raw CSV line and the bytes may not.
        assert raw_line not in repr(statement)
        carried = [
            getattr(statement, field.name) for field in dataclasses.fields(statement)
        ]
        assert not any(isinstance(value, bytes) for value in carried)
