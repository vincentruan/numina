"""Fail-closed PII gate for projected model payloads.

The gate inspects the already-projected payload before it leaves the machine.
Any sensitive hit, closed-schema violation, or internal exception blocks the
whole batch. Detector results carry only category labels, never matched text.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

from apps.backend.app.services.bank_statement.privacy_projection import (
    MODEL_LABELS,
    PAYLOAD_TOP_LEVEL_KEYS,
    PAYLOAD_TRANSACTION_KEYS,
    is_valid_payload_value,
)
from packages.core.logging import get_logger

logger = get_logger(__name__)

_ID_CARD_RE = re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)")
_PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
_ADDRESS_RE = re.compile(r"[省市区路号][一-鿿\d]{2,}[省市区路号]")
_LONG_DIGITS_RE = re.compile(r"(?<!\d)\d{16,19}(?!\d)")


@dataclass(frozen=True)
class GateResult:
    """Outcome of inspecting one payload; never carries matched content."""

    blocked: bool
    hits: tuple[str, ...] = ()


def luhn_check(number: str) -> bool:
    """Return True when *number* passes the Luhn checksum."""
    digits = [int(ch) for ch in number]
    odd = digits[-1::-2]
    even = digits[-2::-2]
    total = sum(odd)
    for digit in even:
        doubled = digit * 2
        total += doubled - 9 if doubled > 9 else doubled
    return total % 10 == 0


def _detect_sensitive_text(text: str) -> set[str]:
    hits: set[str] = set()
    if _ID_CARD_RE.search(text):
        hits.add("id_card")
    if _PHONE_RE.search(text):
        hits.add("phone")
    if _ADDRESS_RE.search(text):
        hits.add("address")
    for match in _LONG_DIGITS_RE.finditer(text):
        if luhn_check(match.group()):
            hits.add("card_number")
            break
    return hits


def _decimal_or_none(value: object) -> Decimal | None:
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None
    return number if number.is_finite() else None


class PIIRedactor:
    """Self-contained PII detector for the projected statement payload."""

    def inspect(
        self, payload: dict[str, Any], sources: list[dict[str, Any]] | None = None
    ) -> GateResult:
        """Return blocked with category labels if anything violates the contract."""
        hits: set[str] = set()
        try:
            if set(payload) != PAYLOAD_TOP_LEVEL_KEYS:
                hits.add("schema")
            labels = payload.get("candidate_labels")
            if labels != list(MODEL_LABELS):
                hits.add("vocabulary")
            items = payload.get("transactions")
            if not isinstance(items, list):
                return GateResult(blocked=True, hits=("schema",))
            if sources is not None and len(items) != len(sources):
                hits.add("schema")

            for index, item in enumerate(items):
                if not isinstance(item, dict):
                    hits.add("schema")
                else:
                    for key, value in item.items():
                        if (
                            key not in PAYLOAD_TRANSACTION_KEYS
                            or not is_valid_payload_value(key, value)
                        ):
                            hits.add("schema")
                        if isinstance(value, str) and _detect_sensitive_text(value):
                            hits.add("sensitive_text")
                    if set(item) != PAYLOAD_TRANSACTION_KEYS:
                        hits.add("schema")

                if sources is not None and index < len(sources):
                    source = sources[index]
                    self._check_source_leak(source, item, hits)
        except Exception:
            logger.warning("statement PII gate failed closed", exc_info=True)
            return GateResult(blocked=True, hits=("gate_error",))

        return GateResult(blocked=bool(hits), hits=tuple(sorted(hits)))

    @staticmethod
    def _check_source_leak(
        source: dict[str, Any], item: dict[str, str], hits: set[str]
    ) -> None:
        rendered = " ".join(str(value) for value in item.values())
        for field in ("counterparty", "name", "notes", "source_filename"):
            raw = source.get(field)
            if isinstance(raw, str) and raw.strip() and raw.strip() in rendered:
                hits.add("raw_text")
        exact = _decimal_or_none(source.get("amount"))
        signless_exact = abs(exact) if exact is not None else None
        if exact is not None:
            # Compare whole field values or parsed numeric equality, never
            # substring containment against bucket names like "50_200".
            for value in item.values():
                projected = _decimal_or_none(value)
                if projected is not None and projected in (exact, signless_exact):
                    hits.add("exact_amount")
                    break
            bucket_value = item.get("amount_bucket", "")
            for token in re.findall(r"(?<![\d_])(\d+(?:\.\d+)?)(?![\d_])", bucket_value):
                if _decimal_or_none(token) == signless_exact:
                    hits.add("exact_amount")
                    break


pii_redactor = PIIRedactor()


__all__ = ["GateResult", "PIIRedactor", "luhn_check", "pii_redactor"]
