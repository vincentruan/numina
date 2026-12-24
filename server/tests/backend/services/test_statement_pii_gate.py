"""Tests for the fail-closed PII gate on projected payloads."""

from datetime import date
from decimal import Decimal

from apps.backend.app.services.bank_statement.pii_gate import PIIRedactor, luhn_check
from apps.backend.app.services.bank_statement.privacy_projection import (
    build_projected_payload,
)

FAMILY_ID = 8_100_001
REACTOR = PIIRedactor()


def _source(**overrides):
    row = {
        "posting_date": date(2026, 11, 3),
        "amount": Decimal("-58.40"),
        "counterparty": "星巴克咖啡",
    }
    row.update(overrides)
    return row


class TestPIIGate:
    def test_luhn_check(self):
        assert luhn_check("4111111111111111") is True
        assert luhn_check("1828512128389180") is False

    def test_valid_projected_payload_passes_including_boundary_amounts(self):
        for amount in ("-49.99", "-50", "-200", "-1000", "-5000", "-2026", "-11"):
            sources = [_source(amount=Decimal(amount))]
            payload = build_projected_payload(sources, FAMILY_ID)
            result = REACTOR.inspect(payload, sources)
            assert result.blocked is False
            assert result.hits == ()

    def test_luhn_card_in_payload_blocks_without_echoing_card(self):
        payload = build_projected_payload([_source()], FAMILY_ID)
        payload["transactions"][0]["merchant_token"] = "mt_4111111111111111"
        payload["candidate_labels"] = ["生存", "投资", "浪费", "未知"]

        result = REACTOR.inspect(payload)

        assert result.blocked is True
        assert "card_number" in result.hits or "schema" in result.hits
        assert "4111111111111111" not in repr(result)

    def test_gate_exception_fails_closed(self, monkeypatch):
        payload = build_projected_payload([_source()], FAMILY_ID)

        def _explode(_text):
            raise RuntimeError("detector crashed")

        monkeypatch.setattr(
            "apps.backend.app.services.bank_statement.pii_gate._detect_sensitive_text",
            _explode,
        )
        result = REACTOR.inspect(payload)

        assert result.blocked is True
        assert "gate_error" in result.hits

    def test_raw_merchant_or_exact_amount_leak_blocks(self):
        sources = [_source()]
        payload = build_projected_payload(sources, FAMILY_ID)
        payload["transactions"][0]["merchant_token"] = "mt_星巴克咖啡"
        payload["transactions"][0]["amount_bucket"] = "58.40"

        result = REACTOR.inspect(payload, sources)

        assert result.blocked is True
        assert "raw_text" in result.hits
        assert "exact_amount" in result.hits

    def test_closed_schema_violation_blocks(self):
        payload = build_projected_payload([_source()], FAMILY_ID)
        payload["transactions"][0]["extra"] = "leak"

        result = REACTOR.inspect(payload)

        assert result.blocked is True
        assert "schema" in result.hits

    def test_out_of_vocabulary_label_blocks(self):
        payload = build_projected_payload([_source()], FAMILY_ID)
        payload["candidate_labels"] = ["生存", "投资", "浪费", "未知", "其他"]

        result = REACTOR.inspect(payload)

        assert result.blocked is True
        assert "vocabulary" in result.hits

    def test_id_card_phone_and_address_detected(self):
        for text in ("110101199003071234", "13800138000", "北京市朝阳区XX路1号"):
            payload = {
                "transactions": [
                    {
                        "merchant_token": "mt_abc",
                        "amount_bucket": "in_lt_50",
                        "month": text,
                    }
                ],
                "candidate_labels": ["生存", "投资", "浪费", "未知"],
            }
            result = REACTOR.inspect(payload)
            assert result.blocked is True
            assert "sensitive_text" in result.hits

    def test_empty_transactions_passes(self):
        result = REACTOR.inspect(build_projected_payload([], FAMILY_ID), [])
        assert result.blocked is False
