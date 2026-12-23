"""Generic interpreter: execute one bank's declaration against one file.

The interpreter is bank-agnostic. Every behaviour it needs comes from the
declaration passed in, so supporting another bank adds configuration and a
golden fixture rather than parser code.

Two properties are load-bearing:

* **Determinism** — the same bytes and the same declaration always produce the
  same transactions.
* **No local retention** — parsing works from bytes held in memory and the
  result carries only normalised values. No statement file or body is written
  to disk or returned.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal

from .errors import AdapterExecutionError, PrivacyGateError
from .extractors import (
    parse_amount,
    rows_from_csv,
    rows_from_pdf,
    rows_from_xlsx,
    unpack_zip,
)
from .gate import PrivacyGate
from .registry import BankAdapterConfig, ContentFormat
from .router import MagicSignal, sniff_magic

# The content format each magic-byte signal is parsed as.
_FORMAT_BY_SIGNAL: dict[MagicSignal, ContentFormat] = {
    MagicSignal.PDF: "pdf_table",
    MagicSignal.XLSX: "xlsx",
    MagicSignal.CSV: "csv",
}


@dataclass(frozen=True)
class ParsedTransaction:
    """One normalised statement line."""

    date: date
    amount: Decimal
    counterparty: str | None = None


@dataclass(frozen=True)
class ParsedStatement:
    """The normalised result of interpreting one file.

    Deliberately carries no raw bytes or statement text: what the collection
    side may retain is the filename and hash, not the statement body.
    """

    bank_id: str
    content_formats: tuple[str, ...]
    magic_signal: str | None
    transactions: tuple[ParsedTransaction, ...] = field(default_factory=tuple)
    parsed_at: datetime = field(default_factory=lambda: datetime.now(UTC))

    @property
    def row_count(self) -> int:
        return len(self.transactions)


def _rows_for_format(
    data: bytes, adapter: BankAdapterConfig, fmt: ContentFormat
) -> list[list[str]]:
    if fmt == "csv":
        return rows_from_csv(data)
    if fmt == "xlsx":
        return rows_from_xlsx(data)
    if fmt == "pdf_table":
        return rows_from_pdf(data)
    raise AdapterExecutionError(
        f"content format {fmt!r} has no direct row extractor",
        bank_id=adapter.bank_id,
        config_field="content_formats",
    )


def _column_index(header: list[str], wanted: str, adapter: BankAdapterConfig) -> int:
    normalised = [cell.strip().casefold() for cell in header]
    target = wanted.strip().casefold()
    if target not in normalised:
        raise AdapterExecutionError(
            f"declared column {wanted!r} is absent from the statement header",
            bank_id=adapter.bank_id,
            config_field="column_mapping",
        )
    return normalised.index(target)


def _parse_date(raw: str, adapter: BankAdapterConfig) -> date:
    try:
        return datetime.strptime(raw.strip(), adapter.date_format).date()
    except ValueError:
        raise AdapterExecutionError(
            f"date {raw!r} does not match declared format {adapter.date_format!r}",
            bank_id=adapter.bank_id,
            config_field="date_format",
        ) from None


def _transactions_from_rows(
    rows: list[list[str]], adapter: BankAdapterConfig
) -> tuple[ParsedTransaction, ...]:
    if not rows:
        raise AdapterExecutionError(
            "statement contains no rows",
            bank_id=adapter.bank_id,
            config_field="content_formats",
        )

    header, body = rows[0], rows[1:]
    date_index = _column_index(header, adapter.column_mapping["date"], adapter)
    amount_index = _column_index(header, adapter.column_mapping["amount"], adapter)
    counterparty_header = adapter.column_mapping.get("counterparty")
    counterparty_index = (
        _column_index(header, counterparty_header, adapter)
        if counterparty_header
        else None
    )

    transactions: list[ParsedTransaction] = []
    for row in body:
        if not any(cell.strip() for cell in row):
            continue
        if len(row) <= max(date_index, amount_index):
            raise AdapterExecutionError(
                "statement row is shorter than the declared column mapping",
                bank_id=adapter.bank_id,
                config_field="column_mapping",
            )
        counterparty = (
            row[counterparty_index].strip() if counterparty_index is not None else None
        )
        transactions.append(
            ParsedTransaction(
                date=_parse_date(row[date_index], adapter),
                amount=parse_amount(row[amount_index], adapter.number_format),
                counterparty=counterparty or None,
            )
        )
    return tuple(transactions)


def _check_declared_engines(adapter: BankAdapterConfig) -> None:
    """Fail loudly when a declaration needs an engine this build does not ship.

    Decryption and OCR arrive with the deferred secure-store and OCR work. A
    declaration that depends on them must not quietly produce partial results.
    """
    if adapter.password_reference is not None:
        raise AdapterExecutionError(
            "declaration requires an open password, but no decryption engine is available",
            bank_id=adapter.bank_id,
            config_field="password_reference",
        )
    if adapter.ocr.enabled:
        raise AdapterExecutionError(
            "declaration requires OCR, but no OCR engine is available",
            bank_id=adapter.bank_id,
            config_field="ocr.enabled",
        )


def interpret(
    data: bytes,
    adapter: BankAdapterConfig,
    *,
    gate: PrivacyGate | None = None,
) -> ParsedStatement:
    """Parse ``data`` using ``adapter``'s declaration.

    Parsing is deny-by-default: without a :class:`PrivacyGate` proving that the
    feature is on and the privacy agreement accepted, nothing is parsed.

    Args:
        data: the statement file's bytes, held in memory only.
        adapter: the bank's declaration, already selected by the router.
        gate: proof that collection is permitted; absent means refused.

    Raises:
        PrivacyGateError: the feature is off or consent is missing. Nothing
            was parsed.
        AdapterExecutionError: the declaration's pipeline cannot run, or the
            statement does not match the declaration.
    """
    if gate is None:
        raise PrivacyGateError("statement import is not enabled")
    gate.require_open()

    _check_declared_engines(adapter)

    signal = sniff_magic(data)
    return ParsedStatement(
        bank_id=adapter.bank_id,
        content_formats=tuple(adapter.content_formats),
        magic_signal=signal.value,
        transactions=_transactions_for_signal(data, adapter, signal, depth=0),
    )


def _transactions_for_signal(
    data: bytes, adapter: BankAdapterConfig, signal: MagicSignal, depth: int
) -> tuple[ParsedTransaction, ...]:
    """Parse ``data`` into transactions, following the declaration's formats."""
    if signal is MagicSignal.ZIP:
        if "zip" not in adapter.content_formats:
            raise AdapterExecutionError(
                "file is a zip archive but the declaration does not declare zip",
                bank_id=adapter.bank_id,
                config_field="content_formats",
            )
        payloads = unpack_zip(data, depth=depth, allowed_nesting=adapter.zip_nesting)
        if not payloads:
            raise AdapterExecutionError(
                "zip archive contained no statement payload",
                bank_id=adapter.bank_id,
                config_field="zip_nesting",
            )
        # Each archive member is a complete statement with its own header row,
        # so it is parsed on its own. Concatenating the raw rows would make the
        # second member's header read as a transaction.
        transactions: list[ParsedTransaction] = []
        for payload in payloads:
            member = _transactions_for_signal(
                payload, adapter, sniff_magic(payload), depth + 1
            )
            transactions.extend(member)
        return tuple(transactions)

    fmt: ContentFormat = _FORMAT_BY_SIGNAL[signal]
    if fmt not in adapter.content_formats:
        raise AdapterExecutionError(
            f"file is {fmt} but the declaration does not declare it",
            bank_id=adapter.bank_id,
            config_field="content_formats",
        )
    rows = _rows_for_format(data, adapter, fmt)
    return _transactions_from_rows(rows, adapter)
