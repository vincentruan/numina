"""Consent lease domain: agreement, crypto, audit, and gate service."""

from packages.domain.consent.agreement import (
    COST_TAGS,
    CURRENT_AGREEMENT_TEXT,
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)

__all__ = [
    "COST_TAGS",
    "CURRENT_AGREEMENT_TEXT",
    "CURRENT_AGREEMENT_VERSION",
    "current_agreement_hash",
]
