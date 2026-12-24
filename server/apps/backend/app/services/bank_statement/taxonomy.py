"""Shared vocabulary of the declarative bank statement pipeline.

A magic-byte signal, a declared content format, and the canonical header names
are all part of one taxonomy: keeping them here avoids encoding the same list in
the router, the registry, and the interpreter.
"""

from __future__ import annotations

from enum import Enum
from typing import Literal

ContentFormat = Literal["pdf_table", "csv", "xlsx", "zip"]

# The canonical transaction fields a declaration may map to a column header.
TRANSACTION_FIELDS = frozenset({"date", "amount", "counterparty"})
REQUIRED_TRANSACTION_FIELDS = frozenset({"date", "amount"})


class MagicSignal(Enum):
    """The content class of an input file, decided from its leading bytes."""

    PDF = "pdf"
    ZIP = "zip"
    XLSX = "xlsx"
    CSV = "csv"
    UNKNOWN = "unknown"


# Signatures an adapter may declare, mapped to the signal they represent.
# Real magic bytes and format names are kept distinct; sniff_magic() decides
# signals from bytes alone, never from a declaration.
SIGNATURE_TO_SIGNAL: dict[str, MagicSignal] = {
    "%PDF-": MagicSignal.PDF,
    "PK\x03\x04": MagicSignal.ZIP,
    "xlsx": MagicSignal.XLSX,
    "csv": MagicSignal.CSV,
}

SIGNAL_TO_FORMAT: dict[MagicSignal, ContentFormat] = {
    MagicSignal.PDF: "pdf_table",
    MagicSignal.XLSX: "xlsx",
    MagicSignal.CSV: "csv",
}

# Raw container signatures shared by sniffing and archive inspection.
PDF_MAGIC = b"%PDF-"
ZIP_MAGIC = b"PK\x03\x04"

# Shared privacy-refusal copy used by the gate and its callers.
CONSENT_REQUIRED_MESSAGE = (
    "privacy agreement has not been accepted; statement import stays off"
)
