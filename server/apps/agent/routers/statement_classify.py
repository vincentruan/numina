"""Lightweight LLM classification endpoint for privacy-minimal statement fallback.

The request schema is a closed allowlist with strict value grammar so an
external model can never receive raw merchant names, exact amounts, filenames,
or card-number-shaped tokens — even if the backend gate is bypassed.
"""

from __future__ import annotations

import re
import time
from collections import defaultdict, deque
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from apps.agent.core.backend_client import BackendClient
from apps.agent.services.statement_classify import classify_with_family_llm
from packages.core.logging import get_logger
from packages.core.statement_labels import MODEL_SHORT_LABELS, normalize_result_labels
from packages.security.service_auth.agent_token_verify import verify_service_token

router = APIRouter(prefix="/statement", tags=["statement"])
logger = get_logger(__name__)

# Per-family + per-user in-memory sliding window (Security Rule #8).
_RATE_LIMIT_WINDOW = 60.0
_RATE_LIMIT_MAX_REQUESTS = 10
_family_windows: dict[str, deque[float]] = defaultdict(deque)
_user_windows: dict[str, deque[float]] = defaultdict(deque)


def _check_rate_limit(family_id: str, user_id: str | None) -> None:
    """Reject with 429 when either family or user window is saturated."""
    now = time.monotonic()
    cutoff = now - _RATE_LIMIT_WINDOW
    for store, key in ((_family_windows, family_id), (_user_windows, user_id)):
        if key is None:
            continue
        window = store[key]
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= _RATE_LIMIT_MAX_REQUESTS:
            logger.warning(
                "[rate_limit] statement classify exceeded %d requests/%ds key=%s",
                _RATE_LIMIT_MAX_REQUESTS,
                _RATE_LIMIT_WINDOW,
                key,
            )
            raise HTTPException(status_code=429, detail="请求过于频繁，请稍后再试")
        window.append(now)

_MERCHANT_TOKEN_RE = re.compile(r"^mt_[a-z]{1,32}$")
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_BUCKETS = frozenset(
    {
        f"{sign}_{suffix}"
        for sign in ("in", "out")
        for suffix in ("lt_50", "50_200", "200_1000", "1000_5000", "gte_5000")
    }
)


class ProjectedTransaction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    merchant_token: str
    amount_bucket: str
    month: str

    @field_validator("merchant_token")
    @classmethod
    def _check_token(cls, value: str) -> str:
        if not _MERCHANT_TOKEN_RE.fullmatch(value):
            raise ValueError("invalid merchant token")
        return value

    @field_validator("amount_bucket")
    @classmethod
    def _check_bucket(cls, value: str) -> str:
        if value not in _BUCKETS:
            raise ValueError("invalid amount bucket")
        return value

    @field_validator("month")
    @classmethod
    def _check_month(cls, value: str) -> str:
        if not _MONTH_RE.fullmatch(value):
            raise ValueError("invalid month")
        return value


class StatementClassifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transactions: list[ProjectedTransaction] = Field(
        default_factory=list, max_length=200
    )
    candidate_labels: tuple[Literal["生存", "投资", "浪费", "未知"], ...] = (
        "生存",
        "投资",
        "浪费",
        "未知",
    )


class LabelConfidence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: Literal["生存", "投资", "浪费"]
    confidence: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)


class ClassificationResult(BaseModel):
    """One row's classification: 0–3 orthogonal short labels plus confidence."""

    model_config = ConfigDict(extra="forbid")

    labels: list[LabelConfidence] = Field(default_factory=list, max_length=3)
    label: Literal["生存", "投资", "浪费", "未知"] | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0, allow_inf_nan=False)


class StatementClassifyResponse(BaseModel):
    results: list[ClassificationResult]


@router.post("/classify", response_model=StatementClassifyResponse)
async def classify_statement_payload(
    body: StatementClassifyRequest,
    _token_family: str = Depends(verify_service_token),
    x_user_id: str | None = Header(None, alias="X-User-Id"),
) -> StatementClassifyResponse:
    """Classify one projected payload with the family's configured LLM."""
    _check_rate_limit(_token_family, x_user_id)
    if body.candidate_labels != MODEL_SHORT_LABELS:
        return StatementClassifyResponse(results=[])
    if not body.transactions:
        return StatementClassifyResponse(results=[])

    payload = body.model_dump()
    client = BackendClient(family_id=_token_family)
    results = await classify_with_family_llm(payload, client)
    normalized: list[ClassificationResult] = []
    for item in results:
        entries = normalize_result_labels(item)
        if entries is None:
            normalized.append(ClassificationResult())
            continue
        labels = [LabelConfidence(label=e["tag"], confidence=e["confidence"]) for e in entries]
        top = labels[0] if labels else None
        label = item.get("label") if isinstance(item, dict) else None
        if label not in ("生存", "投资", "浪费"):
            label = top.label if top else None
        confidence = top.confidence if top else 0.0
        normalized.append(
            ClassificationResult(labels=labels, label=label, confidence=confidence)
        )
    return StatementClassifyResponse(results=normalized)
