"""Verbatim cost labels and consent version for statement import.

The three labels are product copy. They are used verbatim — never reworded,
abbreviated, translated, or reordered — so they live here as constants
rather than being assembled at call sites.

The cost-tag dimension is an orthogonal multi-select dimension (0–3 tags):
each selected tag carries ``priority`` and ``confidence``, and an independent
soft-score vector expresses ambiguous membership. None of this touches
``category_hint`` or ``liability_category``.
"""

import math
from collections.abc import Iterable, Mapping
from typing import Any

from packages.core.statement_labels import MODEL_SHORT_LABELS as MODEL_SHORT_LABELS

COST_TAG_SURVIVAL = "生存成本：体面活着的底线"
COST_TAG_INVESTMENT = "投资成本：未来能变现的种子"
COST_TAG_WASTE = "浪费成本：为情绪买单"

COST_TAGS: tuple[str, ...] = (
    COST_TAG_SURVIVAL,
    COST_TAG_INVESTMENT,
    COST_TAG_WASTE,
)

MAX_COST_TAGS = len(COST_TAGS)

# Short tokens the model may emit in its minimized payload. They map
# deterministically to the verbatim full labels below; "未知" (and any
# out-of-vocabulary token) produces no cost tag and falls back to rules/human
# review.
SHORT_TO_FULL: dict[str, str] = {
    "生存": COST_TAG_SURVIVAL,
    "投资": COST_TAG_INVESTMENT,
    "浪费": COST_TAG_WASTE,
}
FULL_TO_SHORT: dict[str, str] = {full: short for short, full in SHORT_TO_FULL.items()}

# Closed short-token vocabulary and rule confidence threshold for the
# privacy-minimal LLM fallback.
LOW_CONFIDENCE_THRESHOLD: float = 0.6

# Current privacy-agreement version a family must have consented to before
# statement collection may run. Bump when the agreement text changes.
CURRENT_CONSENT_VERSION = "v1"


def validate_cost_tag_label(value: Any) -> str:
    """Return *value* when it is one of the three verbatim cost labels."""
    if not isinstance(value, str) or value not in COST_TAGS:
        raise ValueError(f"unknown cost tag: {value!r}")
    return value


def validate_cost_tag_priority(value: Any) -> int:
    """Return *value* when it is a real integer priority (bool is rejected)."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("cost tag priority must be an integer")
    return value


def validate_confidence(value: Any) -> float:
    """Return *value* as a 0–1 finite float (bool and numeric strings rejected)."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("cost tag confidence must be a number")
    confidence = float(value)
    if not math.isfinite(confidence) or confidence < 0 or confidence > 1:
        raise ValueError("cost tag confidence must be within [0, 1]")
    return confidence


def validate_cost_tags(values: list[str] | None) -> list[str]:
    """Validate 0–3 verbatim cost labels.

    Returns the labels in the canonical ``COST_TAGS`` order so the stored
    representation is stable regardless of selection order.
    """
    if not values:
        return []
    for value in values:
        validate_cost_tag_label(value)
    if len(set(values)) != len(values):
        raise ValueError("duplicate cost tag")
    if len(values) > MAX_COST_TAGS:
        raise ValueError(f"at most {MAX_COST_TAGS} cost tags are allowed")
    return [tag for tag in COST_TAGS if tag in values]


def extract_cost_tag_entries(raw: Any) -> list[dict[str, Any]]:
    """Read stored or payload cost-tag entries as structured dicts.

    Accepts the structured entry list or the legacy list of verbatim label
    strings; legacy strings come back as ``{"tag": label}``. Non-list input
    and malformed entries are ignored so readers never crash on bad JSON.
    """
    if not isinstance(raw, (list, tuple)):
        return []
    entries: list[dict[str, Any]] = []
    for entry in raw:
        if isinstance(entry, str):
            entries.append({"tag": entry})
        elif isinstance(entry, dict) and isinstance(entry.get("tag"), str):
            entries.append(entry)
    return entries


def extract_cost_tag_labels(raw: Any) -> list[str]:
    """Return the tag labels from stored or payload cost-tag entries."""
    return [entry["tag"] for entry in extract_cost_tag_entries(raw)]


def map_short_to_full(tokens: Iterable[str]) -> list[str]:
    """Map model short tokens to verbatim full labels in canonical order.

    ``未知`` and out-of-vocabulary tokens produce no cost tag.
    """
    selected: set[str] = set()
    for token in tokens:
        full = SHORT_TO_FULL.get(token)
        if full is not None:
            selected.add(full)
    return [tag for tag in COST_TAGS if tag in selected]


def map_full_to_short(tags: Iterable[str]) -> list[str]:
    """Project stored verbatim labels back to the model's short-token vocabulary."""
    result: list[str] = []
    seen: set[str] = set()
    for tag in tags:
        short = FULL_TO_SHORT.get(tag)
        if short is None:
            raise ValueError(f"unknown cost tag: {tag!r}")
        if short not in seen:
            seen.add(short)
            result.append(short)
    return result


def validate_cost_tag_items(items: Any) -> list[dict[str, Any]]:
    """Validate structured cost-tag entries and normalize to priority order.

    Each entry is ``{"tag": <verbatim label>, "priority": 1..N, "confidence":
    0..1}``. Priorities must be unique and contiguous starting at 1; missing
    priority/confidence is rejected rather than silently repaired.
    """
    if items is None:
        return []
    if not isinstance(items, (list, tuple)):
        raise ValueError("cost_tag must be a list")
    if len(items) > MAX_COST_TAGS:
        raise ValueError(f"at most {MAX_COST_TAGS} cost tags are allowed")
    normalized: list[dict[str, Any]] = []
    seen_tags: set[str] = set()
    seen_priorities: set[int] = set()
    for raw in items:
        if not isinstance(raw, Mapping):
            raise ValueError("cost_tag entries must be objects")
        tag = validate_cost_tag_label(raw.get("tag"))
        if tag in seen_tags:
            raise ValueError("duplicate cost tag")
        seen_tags.add(tag)
        priority = validate_cost_tag_priority(raw.get("priority"))
        if priority in seen_priorities:
            raise ValueError("duplicate cost tag priority")
        seen_priorities.add(priority)
        confidence = validate_confidence(raw.get("confidence"))
        normalized.append({"tag": tag, "priority": priority, "confidence": confidence})
    expected = set(range(1, len(normalized) + 1))
    if seen_priorities != expected:
        raise ValueError("cost tag priorities must be contiguous starting at 1")
    normalized.sort(key=lambda item: item["priority"])
    return normalized


def validate_cost_tag_scores(
    scores: Any,
    items: list[dict[str, Any]] | None = None,
) -> dict[str, float]:
    """Validate the soft-score vector: one 0–1 score per verbatim label.

    When tags are selected a scores vector is required (the dimension is
    co-produced); no consistency check is imposed between the hard selection
    and the scores — the hard selection stays authoritative.
    """
    if scores is None or (isinstance(scores, Mapping) and not scores):
        if items:
            raise ValueError("cost_tag_scores is required when cost tags are present")
        return {}
    if not isinstance(scores, Mapping):
        raise ValueError("cost_tag_scores must be an object")
    if set(scores.keys()) != set(COST_TAGS):
        raise ValueError("cost_tag_scores must cover the three cost tags")
    return {tag: validate_confidence(scores[tag]) for tag in COST_TAGS}


def normalize_cost_tag_input(
    cost_tag: Any,
    cost_tag_scores: Any = None,
) -> tuple[list[dict[str, Any]] | list[str], dict[str, float] | None]:
    """Normalize boundary input into the two storage shapes.

    The structured entry list is the write shape produced by classification.
    For backward compatibility the legacy list of verbatim label strings is
    still accepted on the confirm boundary, and is persisted in its legacy
    shape unchanged: it carries no priority/confidence and does not invent
    defaults (KTD2). This legacy passthrough is the explicit exception to
    A7's "structured write path" rule.
    """
    if cost_tag is None or (isinstance(cost_tag, (list, tuple)) and not cost_tag):
        scores = validate_cost_tag_scores(cost_tag_scores, [])
        return [], (scores or None)
    if not isinstance(cost_tag, (list, tuple)):
        raise ValueError("cost_tag must be a list")
    if all(isinstance(entry, str) for entry in cost_tag):
        tags = validate_cost_tags(list(cost_tag))
        if cost_tag_scores not in (None, {}):
            raise ValueError("cost_tag_scores requires structured cost_tag entries")
        return tags, None
    items = validate_cost_tag_items(list(cost_tag))
    scores = validate_cost_tag_scores(cost_tag_scores, items)
    return items, scores


def build_cost_tag_items(classifier_output: Iterable[Any]) -> list[dict[str, Any]]:
    """Convert classifier output into ranked structured cost-tag entries.

    ``classifier_output`` is an iterable of ``{"tag": <short token>,
    "confidence": <0..1>}`` mappings or ``(token, confidence)`` pairs.
    Out-of-vocabulary tokens and ``未知`` produce no tag. Priority is assigned
    by confidence descending, ties in ``COST_TAGS`` order.
    """
    candidates: dict[str, float] = {}
    for entry in classifier_output:
        if isinstance(entry, Mapping):
            token = entry.get("tag")
            confidence = entry.get("confidence")
        elif isinstance(entry, (tuple, list)) and len(entry) == 2:
            token, confidence = entry
        else:
            raise ValueError("invalid classifier cost tag output")
        if not isinstance(token, str):
            raise ValueError("cost tag token must be a string")
        full = SHORT_TO_FULL.get(token)
        if full is None:
            continue
        score = validate_confidence(confidence)
        if full in candidates:
            raise ValueError("duplicate cost tag")
        candidates[full] = score
    ordered = sorted(
        candidates.items(),
        key=lambda item: (-item[1], COST_TAGS.index(item[0])),
    )
    return [
        {"tag": tag, "priority": index, "confidence": confidence}
        for index, (tag, confidence) in enumerate(ordered, start=1)
    ]
