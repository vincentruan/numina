"""Tests for the privacy invariants Wave A can enforce.

Covers: the record carries only filename and hash, model input is reduced to a
closed allowlist, a resolved password never reaches a log line or a payload,
and parsed results carry no raw statement body.
"""

import dataclasses
import logging

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterExecutionError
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
from tests.backend.services.bank_statement_conftest import OPEN_GATE, make_config

SENTINEL_PASSWORD = "sentinel-open-password-9f3a"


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
            b"Transaction Date,Amount,Description\n2026-01-02,-12.50,Coffee Shop\n",
            make_config(),
            gate=OPEN_GATE,
        )

        payload = to_model_payload(statement.transactions)

        assert payload["transactions"] == [
            {"date": "2026-01-02", "amount": "-12.50", "counterparty": "Coffee Shop"}
        ]

    def test_payload_drops_free_text_context(self):
        statement = interpret(
            b"Transaction Date,Amount,Description\n2026-01-02,-12.50,Coffee Shop\n",
            make_config(),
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
            b"Transaction Date,Amount\n2026-01-02,-12.50\n",
            make_config(
                column_mapping={"date": "Transaction Date", "amount": "Amount"}
            ),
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

    def test_sentinel_password_never_leaks_on_parse_path(self, caplog):
        """A resolved sentinel password stays out of logs, errors, and payloads.

        The resolver is actually passed into interpret() so the sentinel flows
        through the declared password path, then the deferred-engine refusal is
        checked for leakage and the parsed transactions feed to_model_payload().
        """
        config = make_config(
            password_reference={"store": "config_crypto", "key": "sample_key"}
        )
        resolver = StaticPasswordResolver(
            {("config_crypto", "sample_key"): SENTINEL_PASSWORD}
        )
        csv_bytes = b"Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"

        with (
            caplog.at_level(logging.DEBUG),
            pytest.raises(AdapterExecutionError) as exc_info,
        ):
            interpret(csv_bytes, config, gate=OPEN_GATE, password_resolver=resolver)

        assert exc_info.value.config_field == "password_reference"
        assert SENTINEL_PASSWORD not in str(exc_info.value)
        assert SENTINEL_PASSWORD not in caplog.text

        statement = interpret(csv_bytes, make_config(), gate=OPEN_GATE)
        payload = to_model_payload(
            statement.transactions,
            {"password": SENTINEL_PASSWORD, "currency": "CNY"},
        )
        assert SENTINEL_PASSWORD not in repr(payload)

    def test_missing_secret_in_resolver_refuses_without_echoing_key(self):
        config = make_config(
            password_reference={"store": "config_crypto", "key": "sample_key"}
        )
        resolver = StaticPasswordResolver({})

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                b"Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n",
                config,
                gate=OPEN_GATE,
                password_resolver=resolver,
            )
        assert exc_info.value.config_field == "password_reference"
        assert "sample_key" not in str(exc_info.value)


class TestNoRawRetention:
    def test_parsed_result_keeps_no_raw_bytes(self):
        raw_line = "2026-01-02,-1.00,RAW-BODY"
        raw = f"Transaction Date,Amount,Description\n{raw_line}\n".encode()

        statement = interpret(raw, make_config(), gate=OPEN_GATE)

        # The normalised fields may appear; the raw CSV line and the bytes may not.
        assert raw_line not in repr(statement)
        carried = [
            getattr(statement, field.name) for field in dataclasses.fields(statement)
        ]
        assert not any(isinstance(value, bytes) for value in carried)
