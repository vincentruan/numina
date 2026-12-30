"""Rule-first classification with a privacy-minimal LLM fallback.

Only low-confidence transactions are projected onto the closed payload and
sent through the fail-closed PII gate. Gate hits, exceptions, invalid model
outputs, and unconfigured LLMs all leave those transactions unclassified
(no cost tag written).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

from apps.backend.app.constants.statement_tags import (
    COST_TAGS,
    SHORT_TO_FULL,
    build_cost_tag_items,
)
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.pii_gate import PIIRedactor, pii_redactor
from apps.backend.app.services.bank_statement.privacy_projection import (
    build_projected_payload,
)
from apps.backend.app.services.bank_statement.rule_classifier import (
    RuleClassifier,
    RulePrediction,
    is_low_confidence,
    rule_classifier,
)
from packages.core.logging import get_logger
from packages.core.statement_labels import normalize_result_labels
from packages.domain.consent.audit import append_consent_audit

logger = get_logger(__name__)

ModelCaller = Callable[[dict[str, Any]], dict[str, Any] | None]


def _tag_from_prediction(
    prediction: RulePrediction,
) -> tuple[list[dict[str, Any]] | list[str], dict[str, float] | None]:
    items = build_cost_tag_items([(prediction.token, prediction.confidence)])
    if not items:
        return [], None
    scores = {tag: 0.0 for tag in COST_TAGS}
    for item in items:
        scores[item["tag"]] = item["confidence"]
    return items, scores


def _parse_model_results(
    response: dict[str, Any] | None, count: int
) -> list[list[dict[str, Any]]] | None:
    """Parse orthogonal multi-label results; ``None`` rejects the whole batch."""
    if not isinstance(response, dict):
        return None
    results = response.get("results")
    if not isinstance(results, list) or len(results) != count:
        return None
    parsed: list[list[dict[str, Any]]] = []
    for entry in results:
        labels = normalize_result_labels(entry)
        if labels is None:
            return None
        if labels:
            parsed.append(labels)
        elif entry.get("label") == "未知":
            parsed.append([])
        else:
            return None
    return parsed


def _record_block(
    db: Any,
    *,
    family_id: int,
    lease_id: int | None,
    reason: str,
) -> None:
    if db is None:
        return
    append_consent_audit(
        db,
        family_id=family_id,
        event_type="consent.statement_llm_blocked",
        lease_id=lease_id,
        scope_json=json.dumps({"blocked": True}, sort_keys=True),
    )


def classify_transactions(
    transactions: list[dict[str, Any]],
    *,
    family_id: int,
    gate: PrivacyGate,
    has_configured_llm: bool,
    call_model: ModelCaller | None = None,
    classifier: RuleClassifier = rule_classifier,
    redactor: PIIRedactor = pii_redactor,
    db: Any = None,
    lease_id: int | None = None,
    block_reason: str = "pii_gate_blocked",
) -> dict[int, tuple[list[dict[str, Any]] | list[str], dict[str, float] | None]]:
    """Return cost tags and scores keyed by transaction index.

    A gate is required: without an open gate nothing is classified or sent.
    Entries not present in the returned mapping stay unclassified ("未知").
    """
    if not gate.enabled or not gate.consent_granted:
        return {}
    gate.require_open()
    outcomes: dict[
        int, tuple[list[dict[str, Any]] | list[str], dict[str, float] | None]
    ] = {}

    high: list[tuple[int, RulePrediction]] = []
    low: list[tuple[int, dict[str, Any]]] = []
    for index, transaction in enumerate(transactions):
        prediction = classifier.classify(transaction)
        if is_low_confidence(prediction):
            low.append((index, transaction))
        else:
            high.append((index, prediction))

    for index, prediction in high:
        outcomes[index] = _tag_from_prediction(prediction)

    if not low or not has_configured_llm or call_model is None:
        return outcomes

    low_indices = [index for index, _ in low]
    low_sources = [source for _, source in low]
    try:
        payload = build_projected_payload(low_sources, family_id)
    except Exception:
        logger.warning("statement PII projection failed closed", exc_info=True)
        _record_block(
            db,
            family_id=family_id,
            lease_id=lease_id,
            reason=block_reason,
        )
        return outcomes

    try:
        result = redactor.inspect(payload, low_sources)
    except Exception:
        logger.warning("statement PII gate failed closed", exc_info=True)
        result = None
    if result is None or result.blocked:
        hits = result.hits if result is not None else ("gate_error",)
        logger.info("statement LLM payload blocked family=%s hits=%s", family_id, hits)
        _record_block(
            db,
            family_id=family_id,
            lease_id=lease_id,
            reason=block_reason,
        )
        return outcomes

    try:
        response = call_model(payload)
    except Exception:
        logger.warning(
            "statement LLM fallback failed family=%s", family_id, exc_info=True
        )
        return outcomes

    predictions = _parse_model_results(response, len(low_sources))
    if predictions is None:
        return outcomes

    for index, labels in zip(low_indices, predictions, strict=True):
        if labels:
            scores = {tag: 0.0 for tag in COST_TAGS}
            for item in labels:
                full = SHORT_TO_FULL.get(item["tag"])
                if full is not None:
                    scores[full] = item["confidence"]
            outcomes[index] = (build_cost_tag_items(labels), scores)
    return outcomes


__all__ = ["classify_transactions", "is_low_confidence"]
