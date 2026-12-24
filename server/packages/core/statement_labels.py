"""Shared closed vocabulary for privacy-minimal statement classification.

Both backend and agent enforce this vocabulary; no raw text, full cost label,
or out-of-vocabulary token ever appears in a model payload or response.
"""

from __future__ import annotations

MODEL_SHORT_LABELS: tuple[str, str, str, str] = ("生存", "投资", "浪费", "未知")
MODEL_CANDIDATE_LABELS: frozenset[str] = frozenset(MODEL_SHORT_LABELS)

__all__ = ["MODEL_CANDIDATE_LABELS", "MODEL_SHORT_LABELS"]
