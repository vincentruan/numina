"""Minimal projected payload for privacy-preserving cost classification.

Projection is a closed allowlist: every field is derived from a normalised
transaction, never copied from statement text, filenames, or email headers.
Merchant tokens are family-scoped so a model cannot correlate merchants across
families, and amounts appear only as coarse signed buckets.
"""

from __future__ import annotations

import hashlib
import hmac
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from packages.core.settings import settings
from packages.core.statement_labels import MODEL_SHORT_LABELS

MODEL_LABELS = MODEL_SHORT_LABELS

PAYLOAD_TOP_LEVEL_KEYS = frozenset({"transactions", "candidate_labels"})
PAYLOAD_TRANSACTION_KEYS = frozenset({"merchant_token", "amount_bucket", "month"})

AMOUNT_BUCKETS: tuple[tuple[Decimal, str], ...] = (
    (Decimal("50"), "lt_50"),
    (Decimal("200"), "50_200"),
    (Decimal("1000"), "200_1000"),
    (Decimal("5000"), "1000_5000"),
)
_LAST_BUCKET = "gte_5000"

_MERCHANT_TOKEN_RE = re.compile(r"^mt_[a-z]{1,32}$")
_AMOUNT_BUCKET_VALUES = frozenset(
    {f"{sign}_{name}" for sign in ("in", "out") for _, name in AMOUNT_BUCKETS}
    | {f"{sign}_{_LAST_BUCKET}" for sign in ("in", "out")}
)
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_HEX = "abcdefghijklmnopqrstuvwxyz"


def normalize_merchant(value: object) -> str:
    """Normalise a merchant string for stable within-family tokenisation."""
    if value is None:
        return ""
    return re.sub(r"\s+", "", str(value)).strip().casefold()


def _encoding_key() -> bytes:
    key = settings.STATEMENT_MERCHANT_TOKEN_KEY
    if not key:
        raise RuntimeError("STATEMENT_MERCHANT_TOKEN_KEY is not configured")
    return key.encode("utf-8")


def merchant_token(raw: object, family_id: int) -> str:
    """Return a stable, opaque, family-scoped, digits-free merchant token."""
    normalized = normalize_merchant(raw)
    if not normalized:
        return "mt_empty"
    digest = hmac.new(
        _encoding_key(),
        f"{family_id}:{normalized}".encode(),
        hashlib.sha256,
    ).digest()
    # Base-26 over the digest yields lowercase letters only, so tokens cannot
    # resemble card numbers or exact amounts.
    number = int.from_bytes(digest[:16], "big")
    chars: list[str] = []
    for _ in range(24):
        number, remainder = divmod(number, 26)
        chars.append(_HEX[remainder])
    return "mt_" + "".join(chars)


def amount_bucket(amount: object) -> str:
    """Map a signed amount to a coarse bucket (exact values never leave)."""
    try:
        value = Decimal(str(amount))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError("amount is not a decimal number") from exc
    if not value.is_finite():
        raise ValueError("amount is not finite")
    prefix = "out_" if value < 0 else "in_"
    magnitude = abs(value)
    for boundary, name in AMOUNT_BUCKETS:
        if magnitude < boundary:
            return f"{prefix}{name}"
    return f"{prefix}{_LAST_BUCKET}"


def month_token(posting_date: object) -> str:
    """Return the posting month as YYYY-MM."""
    if isinstance(posting_date, datetime):
        return posting_date.date().strftime("%Y-%m")
    if isinstance(posting_date, date):
        return posting_date.strftime("%Y-%m")
    text = str(posting_date).strip()[:10]
    try:
        return date.fromisoformat(text).strftime("%Y-%m")
    except ValueError as exc:
        raise ValueError("posting_date is not an ISO date") from exc


def project_transaction(transaction: dict[str, Any], family_id: int) -> dict[str, str]:
    """Project one transaction onto the closed model field list."""
    return {
        "merchant_token": merchant_token(transaction.get("counterparty"), family_id),
        "amount_bucket": amount_bucket(transaction.get("amount")),
        "month": month_token(transaction.get("posting_date")),
    }


def build_projected_payload(
    transactions: list[dict[str, Any]], family_id: int
) -> dict[str, Any]:
    """Build the complete minimal model payload for one low-confidence batch."""
    return {
        "transactions": [project_transaction(item, family_id) for item in transactions],
        "candidate_labels": list(MODEL_LABELS),
    }


def is_valid_payload_value(key: str, value: object) -> bool:
    """Validate a projected field value against the closed grammar."""
    if not isinstance(value, str):
        return False
    if key == "merchant_token":
        return _MERCHANT_TOKEN_RE.fullmatch(value) is not None
    if key == "amount_bucket":
        return value in _AMOUNT_BUCKET_VALUES
    if key == "month":
        return _MONTH_RE.fullmatch(value) is not None
    return False


__all__ = [
    "AMOUNT_BUCKETS",
    "MODEL_LABELS",
    "PAYLOAD_TOP_LEVEL_KEYS",
    "PAYLOAD_TRANSACTION_KEYS",
    "amount_bucket",
    "build_projected_payload",
    "is_valid_payload_value",
    "merchant_token",
    "month_token",
    "normalize_merchant",
    "project_transaction",
]
