"""Tests for rule-first classification and the privacy-minimal LLM fallback."""

import json
from datetime import date
from decimal import Decimal
from unittest.mock import patch

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
)
from apps.backend.app.services.bank_statement.classification import (
    classify_transactions,
)
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.privacy_projection import (
    PAYLOAD_TOP_LEVEL_KEYS,
)
from apps.backend.app.services.bank_statement.rule_classifier import (
    RulePrediction,
    is_low_confidence,
)
from packages.db.models.consent_lease import ConsentAuditEvent

OPEN_GATE = PrivacyGate.enable(consent_granted=True)
CLOSED_GATE = PrivacyGate(enabled=False, consent_granted=False)
FAMILY_ID = 8_100_001


def _tx(**overrides):
    row = {
        "posting_date": date(2026, 11, 3),
        "amount": Decimal("-58.40"),
        "counterparty": "星巴克咖啡",
        "currency": "CNY",
    }
    row.update(overrides)
    return row


def _labels(outcomes, index):
    items, scores = outcomes.get(index, ([], None))
    labels = [entry["tag"] if isinstance(entry, dict) else entry for entry in items]
    return labels, scores


class TestClassification:
    def test_high_confidence_rule_labels_without_model(self):
        calls = []

        def call_model(payload):
            calls.append(payload)
            return {"results": [{"label": "浪费", "confidence": 0.9}]}

        outcomes = classify_transactions(
            [_tx(counterparty="菜市场")],
            family_id=FAMILY_ID,
            gate=OPEN_GATE,
            has_configured_llm=True,
            call_model=call_model,
        )

        assert _labels(outcomes, 0)[0] == [COST_TAG_SURVIVAL]
        assert calls == []

    def test_low_confidence_without_llm_leaves_unclassified(self):
        calls = []
        outcomes = classify_transactions(
            [_tx(counterparty="未知商户XYZ")],
            family_id=FAMILY_ID,
            gate=OPEN_GATE,
            has_configured_llm=False,
            call_model=lambda payload: calls.append(payload),
        )

        assert outcomes == {}
        assert calls == []

    def test_low_confidence_sends_closed_payload_and_maps_short_token(self):
        captured = []

        def call_model(payload):
            captured.append(payload)
            return {"results": [{"label": "投资", "confidence": 0.82}]}

        outcomes = classify_transactions(
            [_tx(counterparty="未知商户XYZ", amount=Decimal("-1200.00"))],
            family_id=FAMILY_ID,
            gate=OPEN_GATE,
            has_configured_llm=True,
            call_model=call_model,
        )

        assert len(captured) == 1
        assert set(captured[0]) == PAYLOAD_TOP_LEVEL_KEYS
        assert "未知商户XYZ" not in repr(captured[0])
        assert "1200.00" not in repr(captured[0])
        labels, scores = _labels(outcomes, 0)
        assert labels == [COST_TAG_INVESTMENT]
        assert scores[COST_TAG_INVESTMENT] == 0.82
        assert scores[COST_TAG_SURVIVAL] == 0.0
        assert scores[COST_TAG_WASTE] == 0.0

    def test_luhn_hit_blocks_batch_records_audit_and_never_calls_model(self, db):
        calls = []
        payload = {
            "transactions": [
                {
                    "merchant_token": "mt_4111111111111111",
                    "amount_bucket": "out_50_200",
                    "month": "2026-11",
                }
            ],
            "candidate_labels": ["生存", "投资", "浪费", "未知"],
        }

        def call_model(_payload):
            calls.append(_payload)
            return {"results": [{"label": "生存", "confidence": 0.9}]}

        with patch(
            "apps.backend.app.services.bank_statement.classification.build_projected_payload",
            return_value=payload,
        ):
            outcomes = classify_transactions(
                [_tx(counterparty="未知商户XYZ")],
                family_id=FAMILY_ID,
                gate=OPEN_GATE,
                has_configured_llm=True,
                call_model=call_model,
                db=db,
                lease_id=123,
            )

        assert outcomes == {}
        assert calls == []
        events = (
            db.query(ConsentAuditEvent)
            .filter_by(event_type="consent.statement_llm_blocked")
            .all()
        )
        assert len(events) == 1
        assert "4111111111111111" not in repr(events[0].__dict__)
        assert json.loads(events[0].scope_json) == {"blocked": True}

    def test_gate_exception_fails_closed_and_audits(self, db):
        calls = []

        class BrokenRedactor:
            def inspect(self, _payload, _sources=None):
                raise RuntimeError("detector failed")

        outcomes = classify_transactions(
            [_tx(counterparty="未知商户XYZ")],
            family_id=FAMILY_ID,
            gate=OPEN_GATE,
            has_configured_llm=True,
            call_model=lambda payload: calls.append(payload),
            redactor=BrokenRedactor(),
            db=db,
        )

        assert outcomes == {}
        assert calls == []
        assert (
            db.query(ConsentAuditEvent)
            .filter_by(event_type="consent.statement_llm_blocked")
            .count()
            == 1
        )

    def test_out_of_vocabulary_and_count_mismatch_fall_to_unknown(self):
        for response in (
            {"results": [{"label": "生存成本：体面活着的底线", "confidence": 0.9}]},
            {"results": []},
            {"results": [{"label": "生存", "confidence": 2.0}]},
            {"results": [{"label": "未知", "confidence": 0.9}]},
            None,
        ):
            outcomes = classify_transactions(
                [_tx(counterparty="未知商户XYZ")],
                family_id=FAMILY_ID,
                gate=OPEN_GATE,
                has_configured_llm=True,
                call_model=lambda payload, response=response: response,
            )
            assert outcomes == {}

    def test_model_exception_leaves_unknown_without_raising(self):
        def boom(_payload):
            raise TimeoutError("model timeout")

        outcomes = classify_transactions(
            [_tx(counterparty="未知商户XYZ")],
            family_id=FAMILY_ID,
            gate=OPEN_GATE,
            has_configured_llm=True,
            call_model=boom,
        )

        assert outcomes == {}

    def test_closed_gate_returns_no_classification(self):
        calls = []
        outcomes = classify_transactions(
            [_tx(counterparty="菜市场")],
            family_id=FAMILY_ID,
            gate=CLOSED_GATE,
            has_configured_llm=True,
            call_model=lambda payload: calls.append(payload),
        )

        assert outcomes == {}
        assert calls == []

    def test_low_confidence_threshold(self):
        assert is_low_confidence(RulePrediction("生存", 0.59)) is True
        assert is_low_confidence(RulePrediction("生存", 0.6)) is False
        assert is_low_confidence(RulePrediction("未知", 1.0)) is True
