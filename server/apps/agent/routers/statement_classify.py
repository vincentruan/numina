"""Lightweight LLM classification endpoint for privacy-minimal statement fallback.

The request schema is a closed allowlist with strict value grammar so an
external model can never receive raw merchant names, exact amounts, filenames,
or card-number-shaped tokens — even if the backend gate is bypassed.
"""

from __future__ import annotations

import re
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, field_validator

from apps.agent.core.backend_client import BackendClient
from apps.agent.services.statement_classify import classify_with_family_llm
from packages.core.logging import get_logger
from packages.security.service_auth.agent_token_verify import verify_service_token

router = APIRouter(prefix="/statement", tags=["statement"])
logger = get_logger(__name__)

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


class ClassificationResult(BaseModel):
    label: Literal["生存", "投资", "浪费", "未知"]
    confidence: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)


class StatementClassifyResponse(BaseModel):
    results: list[ClassificationResult]


@router.post("/classify", response_model=StatementClassifyResponse)
async def classify_statement_payload(
    body: StatementClassifyRequest,
    _token_family: str = Depends(verify_service_token),
) -> StatementClassifyResponse:
    """Classify one projected payload with the family's configured LLM."""
    if body.candidate_labels != ("生存", "投资", "浪费", "未知"):
        return StatementClassifyResponse(results=[])
    if not body.transactions:
        return StatementClassifyResponse(results=[])

    payload = body.model_dump()
    client = BackendClient(family_id=_token_family)
    results = await classify_with_family_llm(payload, client)
    return StatementClassifyResponse(
        results=[ClassificationResult.model_validate(item) for item in results]
    )
