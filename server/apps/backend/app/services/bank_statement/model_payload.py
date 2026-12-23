"""Reduce parsed transactions to the minimum a classification model needs.

The allowlist is closed: anything not named here is dropped, including free-text
fields, account identifiers, and anything the caller puts in ``context`` that is
not explicitly permitted. Keeping it closed is what makes the privacy guarantee
checkable — an open field list would silently widen as callers add keys.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from .interpreter import ParsedTransaction

# The only context keys a classification model may receive.
_ALLOWED_CONTEXT_KEYS = frozenset({"currency", "statement_month"})


def _transaction_payload(transaction: ParsedTransaction) -> dict[str, str]:
    item = {
        "date": transaction.date.isoformat(),
        "amount": str(transaction.amount),
    }
    if transaction.counterparty:
        item["counterparty"] = transaction.counterparty
    return item


def to_model_payload(
    transactions: Iterable[ParsedTransaction],
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build the model input for a classification pass.

    Args:
        transactions: normalised statement lines.
        context: optional extra context; only allowlisted keys survive.

    Returns:
        A payload containing the allowlisted context keys and one entry per
        transaction, with no statement body, credential, or free-text field.
    """
    payload: dict[str, Any] = {}
    for key in _ALLOWED_CONTEXT_KEYS:
        if context and key in context:
            payload[key] = context[key]

    payload["transactions"] = [_transaction_payload(item) for item in transactions]
    return payload
