"""Tests for closed payload projection of statement transactions."""

from datetime import date, datetime
from decimal import Decimal

import pytest

from apps.backend.app.services.bank_statement.privacy_projection import (
    MODEL_LABELS,
    PAYLOAD_TOP_LEVEL_KEYS,
    PAYLOAD_TRANSACTION_KEYS,
    amount_bucket,
    build_projected_payload,
    merchant_token,
    month_token,
    project_transaction,
)

FAMILY_A = 8_100_001
FAMILY_B = 8_100_002


def _tx(**overrides):
    row = {
        "posting_date": date(2026, 11, 3),
        "amount": Decimal("-58.40"),
        "counterparty": "星巴克咖啡",
        "currency": "CNY",
        "notes": "CARD 4111111111111111 张三",
        "bank": "招商银行",
        "posting_file": "november.pdf",
    }
    row.update(overrides)
    return row


class TestClosedProjection:
    def test_payload_keys_are_closed(self):
        payload = build_projected_payload([_tx()], FAMILY_A)

        assert set(payload) == PAYLOAD_TOP_LEVEL_KEYS
        assert set(payload["transactions"][0]) == PAYLOAD_TRANSACTION_KEYS
        assert payload["candidate_labels"] == list(MODEL_LABELS)

    def test_merchant_token_stable_within_family_and_case_whitespace_insensitive(self):
        first = merchant_token("星巴克咖啡", FAMILY_A)
        second = merchant_token("  星巴克  咖啡 ", FAMILY_A)
        third = merchant_token("星巴克咖啡", FAMILY_A)

        assert first == second == third
        assert first.startswith("mt_")
        assert first[3:].isalpha()
        assert "星巴克" not in first

    def test_merchant_token_differs_across_families(self):
        assert merchant_token("星巴克咖啡", FAMILY_A) != merchant_token(
            "星巴克咖啡", FAMILY_B
        )

    def test_amount_bucket_boundaries(self):
        assert amount_bucket(Decimal("49.99")) == "in_lt_50"
        assert amount_bucket(Decimal("50")) == "in_50_200"
        assert amount_bucket(Decimal("199.99")) == "in_50_200"
        assert amount_bucket(Decimal("200")) == "in_200_1000"
        assert amount_bucket(Decimal("1000")) == "in_1000_5000"
        assert amount_bucket(Decimal("5000")) == "in_gte_5000"
        assert amount_bucket(Decimal("-58.40")) == "out_50_200"
        assert amount_bucket(Decimal("0")) == "in_lt_50"

    def test_month_token(self):
        assert month_token(date(2026, 11, 3)) == "2026-11"
        assert month_token(datetime(2026, 12, 31, 23, 59)) == "2026-12"
        assert month_token("2026-01-09") == "2026-01"

    def test_sensitive_values_never_appear_in_serialized_payload(self):
        source = _tx()
        payload = build_projected_payload([source], FAMILY_A)

        rendered = repr(payload)
        for forbidden in (
            "星巴克咖啡",
            "58.40",
            "4111111111111111",
            "张三",
            "招商银行",
            "november.pdf",
            "CARD",
        ):
            assert forbidden not in rendered

    def test_empty_merchant_has_fixed_token(self):
        assert merchant_token(None, FAMILY_A) == "mt_empty"

    def test_invalid_amount_rejected(self):
        with pytest.raises(ValueError):
            amount_bucket("not-a-number")

    def test_project_transaction_uses_closed_fields(self):
        projected = project_transaction(_tx(), FAMILY_A)

        assert set(projected) == PAYLOAD_TRANSACTION_KEYS
        assert projected["amount_bucket"] == "out_50_200"
        assert projected["month"] == "2026-11"
