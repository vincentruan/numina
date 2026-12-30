"""Shared closed vocabulary for privacy-minimal statement classification.

Both backend and agent enforce this vocabulary; no raw text, full cost label,
or out-of-vocabulary token ever appears in a model payload or response.

``ClassificationResult`` carries ``labels`` (0–3 short tokens, orthogonal
multi-select) plus a per-token confidence map and a single ``confidence`` for
single-label compatibility with older callers.
"""

from __future__ import annotations

from typing import Any

MODEL_SHORT_LABELS: tuple[str, str, str, str] = ("生存", "投资", "浪费", "未知")
MODEL_CANDIDATE_LABELS: frozenset[str] = frozenset(MODEL_SHORT_LABELS)
MODEL_COST_LABELS: frozenset[str] = frozenset(MODEL_SHORT_LABELS[:3])
MAX_SELECTED_LABELS = len(MODEL_COST_LABELS)


def normalize_result_labels(value: Any) -> list[dict[str, Any]] | None:
    """Validate a model's multi-label output into ranked ``{tag, confidence}`` entries.

    Accepts either ``{"labels": [{"label": ..., "confidence": ...}, ...]}`` or a
    single ``{"label": ..., "confidence": ...}``. Returns ``None`` on any
    closed-vocabulary, duplicate, shape, or confidence violation.
    """
    if not isinstance(value, dict):
        return None
    if "labels" in value:
        raw_labels = value["labels"]
        if not isinstance(raw_labels, list) or len(raw_labels) > MAX_SELECTED_LABELS:
            return None
        entries = list(raw_labels)
        if not entries and value.get("label") in MODEL_COST_LABELS:
            entries = [{"label": value["label"], "confidence": value.get("confidence", 0.0)}]
    elif "label" in value:
        if value["label"] == "未知":
            return []
        entries = [value]
    else:
        return None

    parsed: list[dict[str, Any]] = []
    seen: set[str] = set()
    for entry in entries:
        if not isinstance(entry, dict):
            return None
        label = entry.get("label") if "label" in entry else entry.get("tag")
        confidence = entry.get("confidence")
        if not isinstance(label, str) or label not in MODEL_COST_LABELS:
            return None
        if label in seen:
            return None
        if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
            return None
        score = float(confidence)
        if not 0.0 <= score <= 1.0 or score != score or score in (float("inf"), float("-inf")):
            return None
        seen.add(label)
        parsed.append({"tag": label, "confidence": score})
    return parsed


__all__ = [
    "MAX_SELECTED_LABELS",
    "MODEL_CANDIDATE_LABELS",
    "MODEL_COST_LABELS",
    "MODEL_SHORT_LABELS",
    "normalize_result_labels",
]
