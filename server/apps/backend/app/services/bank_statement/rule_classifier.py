"""Rule-first cost classification for statement transactions.

The built-in keyword table is a minimal, deterministic starting point. It
returns short tokens from the closed model vocabulary and a 0-1 confidence,
so an ambiguous row is routed to the privacy-minimal LLM fallback rather than
being guessed.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from apps.backend.app.constants.statement_tags import (
    LOW_CONFIDENCE_THRESHOLD,
    MODEL_SHORT_LABELS,
)

_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("投资", ("基金", "股票", "证券", "定投", "理财", "债券", "充值投资")),
    (
        "生存",
        ("超市", "菜市场", "水电", "房租", "医疗", "药房", "公交", "地铁", "米面"),
    ),
    ("浪费", ("游戏", "酒吧", "奢侈品", "打赏", "娱乐", "奶茶", "化妆品")),
)


@dataclass(frozen=True)
class RulePrediction:
    """One rule classification outcome; ``token='未知'`` means low confidence."""

    token: str
    confidence: float


class RuleClassifier(Protocol):
    """Contract for rule-first classification of one transaction."""

    def classify(self, transaction: dict) -> RulePrediction: ...


class KeywordRuleClassifier:
    """Minimal built-in keyword rules; unmatched rows stay low confidence."""

    def classify(self, transaction: dict) -> RulePrediction:
        text = " ".join(
            str(transaction.get(field) or "")
            for field in ("counterparty", "name", "notes")
        ).casefold()
        if not text.strip():
            return RulePrediction("未知", 0.0)

        matched = [
            (token, confidence)
            for token, confidence in (
                ("投资", 0.9),
                ("生存", 0.85),
                ("浪费", 0.75),
            )
            if any(keyword in text for keyword in _KEYWORDS_by_token(token))
        ]
        if len(matched) == 1:
            token, confidence = matched[0]
            if token in MODEL_SHORT_LABELS:
                return RulePrediction(token, confidence)
        return RulePrediction("未知", 0.0)


def _KEYWORDS_by_token(token: str) -> tuple[str, ...]:
    for name, keywords in _KEYWORDS:
        if name == token:
            return keywords
    return ()


def is_low_confidence(prediction: RulePrediction) -> bool:
    """True when the rule outcome must be escalated to the LLM fallback."""
    return (
        prediction.token not in MODEL_SHORT_LABELS
        or prediction.token == "未知"
        or prediction.confidence < LOW_CONFIDENCE_THRESHOLD
    )


rule_classifier = KeywordRuleClassifier()


__all__ = [
    "KeywordRuleClassifier",
    "RuleClassifier",
    "RulePrediction",
    "is_low_confidence",
    "rule_classifier",
]
