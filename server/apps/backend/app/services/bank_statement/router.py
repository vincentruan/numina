"""Magic-byte routing from a file to its declarative adapter.

Routing uses file *content* as the primary signal. Extensions and file names
are never consulted: a statement renamed to ``.pdf`` whose bytes are a zip must
route to the zip pipeline. Sender and subject patterns only break ties between
adapters that declare the same content format.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass

from .errors import AdapterRoutingError
from .registry import BankAdapterConfig
from .taxonomy import PDF_MAGIC, SIGNATURE_TO_SIGNAL, ZIP_MAGIC, MagicSignal

# Files shorter than this cannot carry a reliable signature.
_MIN_SIGNATURE_BYTES = 12

_XLSX_MARKER = b"[Content_Types].xml"


@dataclass(frozen=True, slots=True)
class EmailHeaders:
    """Auxiliary routing signals (never used in place of file magic bytes)."""

    from_header: str | None = None
    subject_header: str | None = None


def sniff_magic(data: bytes) -> MagicSignal:
    """Classify ``data`` from its content alone.

    Raises:
        AdapterRoutingError: the input is too short to classify, or its bytes
            match no supported statement container.
    """
    if len(data) < _MIN_SIGNATURE_BYTES:
        raise AdapterRoutingError(
            f"input too short to classify ({len(data)} bytes, "
            f"minimum {_MIN_SIGNATURE_BYTES})",
            magic_signal=MagicSignal.UNKNOWN.value,
            reason="input shorter than minimum signature length",
        )

    if data.startswith(PDF_MAGIC):
        return MagicSignal.PDF

    if data.startswith(ZIP_MAGIC):
        # An XLSX workbook is a zip container, so the marker decides which
        # pipeline owns the file.
        if _XLSX_MARKER in data[:4096]:
            return MagicSignal.XLSX
        return MagicSignal.ZIP

    try:
        head = data[:4096].decode("utf-8-sig")
    except UnicodeDecodeError:
        raise AdapterRoutingError(
            "unrecognised file content",
            magic_signal=MagicSignal.UNKNOWN.value,
            reason="leading bytes are not valid UTF-8 text",
        ) from None

    first_line = head.splitlines()[0] if head.splitlines() else ""
    if "," in first_line or "\t" in first_line or ";" in first_line:
        return MagicSignal.CSV

    raise AdapterRoutingError(
        "unrecognised file content",
        magic_signal=MagicSignal.UNKNOWN.value,
        reason="leading bytes match no supported container or delimited header",
    )


def _declared_signals(config: BankAdapterConfig) -> set[MagicSignal]:
    return {
        SIGNATURE_TO_SIGNAL[signature]
        for signature in config.magic_signatures
        if signature in SIGNATURE_TO_SIGNAL
    }


def _matches_sender(config: BankAdapterConfig, headers: EmailHeaders) -> bool:
    from_matches = headers.from_header is None or bool(
        re.search(config.from_pattern, headers.from_header, re.IGNORECASE)
    )
    subject_matches = headers.subject_header is None or bool(
        re.search(config.subject_pattern, headers.subject_header, re.IGNORECASE)
    )
    return from_matches and subject_matches


def route_adapter(
    data: bytes,
    headers: EmailHeaders,
    configs: Iterable[BankAdapterConfig],
) -> BankAdapterConfig:
    """Select the adapter that owns ``data``.

    Content signature decides first. Sender and subject patterns only
    disambiguate when several adapters declare the same signal; a tie that the
    headers cannot resolve is an error rather than a silent guess.

    Raises:
        AdapterRoutingError: the content is unclassifiable, no adapter declares
            it, or several adapters claim it and the headers do not separate them.
    """
    signal = sniff_magic(data)
    candidates = [config for config in configs if signal in _declared_signals(config)]

    if not candidates:
        raise AdapterRoutingError(
            f"no adapter declares content format {signal.value}",
            magic_signal=signal.value,
            reason="no declaration claims the detected content signal",
        )

    if len(candidates) == 1:
        return candidates[0]

    narrowed = [config for config in candidates if _matches_sender(config, headers)]
    if len(narrowed) == 1:
        return narrowed[0]

    raise AdapterRoutingError(
        f"ambiguous adapter selection for {signal.value}: "
        f"candidates={sorted(config.bank_id for config in candidates)}",
        magic_signal=signal.value,
        reason="From/Subject did not disambiguate candidate declarations",
    )
