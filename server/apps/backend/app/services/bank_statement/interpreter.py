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

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal

from .errors import AdapterExecutionError, AdapterRoutingError, PrivacyGateError
from .extractors import (
    MAX_INPUT_BYTES,
    MAX_ZIP_NESTING,
    parse_amount,
    rows_from_csv,
    rows_from_pdf,
    rows_from_pdf_vision,
    rows_from_xlsx,
    unpack_zip,
)
from .gate import PrivacyGate
from .password_resolver import PasswordResolver, default_password_resolver
from .registry import BankAdapterConfig, ContentFormat
from .router import MagicSignal, sniff_magic
from .taxonomy import SIGNAL_TO_FORMAT


@dataclass(frozen=True)
class ParsedTransaction:
    """One normalised statement line."""

    date: date
    amount: Decimal
    counterparty: str | None = None
    currency: str | None = None


@dataclass(frozen=True)
class StatementSource:
    """Which declaration and content signal produced a parsed statement."""

    bank_id: str
    content_formats: tuple[ContentFormat, ...]
    magic_signal: str | None
    row_count: int


@dataclass(frozen=True)
class StatementBalance:
    """Statement-level balance figures extracted from summary rows.

    Each field is ``None`` when the declaration does not name a label for it
    or the statement does not print it; a missing opening/closing balance makes
    the statement unverifiable rather than balanced.
    """

    opening_balance: Decimal | None = None
    closing_balance: Decimal | None = None
    debit_total: Decimal | None = None
    credit_total: Decimal | None = None


@dataclass(frozen=True)
class ParsedStatement:
    """The normalised result of interpreting one file.

    Deliberately carries no raw bytes or statement text: what the collection
    side may retain is the filename and hash, not the statement body.
    """

    source: StatementSource
    transactions: tuple[ParsedTransaction, ...] = field(default_factory=tuple)
    balance: StatementBalance | None = None
    parsed_at: datetime = field(default_factory=lambda: datetime.now(UTC))


# One extractor per directly parseable content format.
_ROW_EXTRACTORS: dict[ContentFormat, Callable[[bytes], list[list[str]]]] = {
    "csv": rows_from_csv,
    "xlsx": rows_from_xlsx,
    "pdf_table": rows_from_pdf,
}

# Optional OCR engine injected for declarations with ``ocr.enabled``.
_OCR_ENGINE: Callable[[bytes], list[list[str]]] | None = None


def set_ocr_engine(engine: Callable[[bytes], list[list[str]]] | None) -> None:
    """Register an OCR/vision engine for scanned statement declarations."""
    global _OCR_ENGINE
    _OCR_ENGINE = engine


def _rows_for_format(
    data: bytes,
    adapter: BankAdapterConfig,
    fmt: ContentFormat,
    *,
    password_resolver: PasswordResolver | None = None,
) -> list[list[str]]:
    if fmt == "pdf_table" and adapter.ocr.enabled:
        return rows_from_pdf_vision(data, _OCR_ENGINE)
    extractor = _ROW_EXTRACTORS.get(fmt)
    if extractor is None:
        raise AdapterExecutionError(
            f"content format {fmt!r} has no direct row extractor",
            bank_id=adapter.bank_id,
            config_field="content_formats",
        )
    if fmt == "pdf_table" and adapter.password_reference is not None:
        resolver = password_resolver or default_password_resolver()
        ref = adapter.password_reference
        password = resolver.resolve(ref.store, ref.key)
        if password is None:
            raise AdapterExecutionError(
                "declaration references an open password that the resolver does not hold",
                bank_id=adapter.bank_id,
                config_field="password_reference",
            )
        return rows_from_pdf(data, password)
    return extractor(data)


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


def _split_summary_rows(
    body: list[list[str]], adapter: BankAdapterConfig
) -> tuple[list[list[str]], StatementBalance | None]:
    """Separate declared balance-summary rows from transaction rows.

    Returns the remaining transaction rows and the extracted balance. When the
    declaration names no ``balance_summary``, every row stays a transaction row
    and the balance is ``None``.
    """
    if not adapter.balance_summary:
        return body, None

    labels = {
        label.strip().casefold(): role
        for role, label in adapter.balance_summary.items()
    }
    values: dict[str, Decimal] = {}
    transaction_rows: list[list[str]] = []
    for row in body:
        matched_index: int | None = None
        for index, cell in enumerate(row):
            if cell.strip().casefold() in labels:
                matched_index = index
                break
        if matched_index is None:
            transaction_rows.append(row)
            continue
        role = labels[row[matched_index].strip().casefold()]
        value_cell = next(
            (cell for cell in row[matched_index + 1 :] if cell.strip()), None
        )
        if value_cell is None:
            raise AdapterExecutionError(
                f"balance summary label for {role!r} has no value",
                bank_id=adapter.bank_id,
                config_field="balance_summary",
            )
        try:
            values[role] = parse_amount(value_cell, adapter.number_format)
        except AdapterExecutionError as exc:
            exc.bind_context(bank_id=adapter.bank_id, config_field="number_format")
            raise

    return transaction_rows, StatementBalance(
        opening_balance=values.get("opening_balance"),
        closing_balance=values.get("closing_balance"),
        debit_total=values.get("debit_total"),
        credit_total=values.get("credit_total"),
    )


def _transactions_from_rows(
    rows: list[list[str]], adapter: BankAdapterConfig
) -> tuple[tuple[ParsedTransaction, ...], StatementBalance | None]:
    if not rows:
        raise AdapterExecutionError(
            "statement contains no rows",
            bank_id=adapter.bank_id,
            config_field="content_formats",
        )

    header, body = rows[0], rows[1:]
    body, balance = _split_summary_rows(body, adapter)
    date_index = _column_index(header, adapter.column_mapping["date"], adapter)
    amount_index = _column_index(header, adapter.column_mapping["amount"], adapter)
    counterparty_header = adapter.column_mapping.get("counterparty")
    counterparty_index = (
        _column_index(header, counterparty_header, adapter)
        if counterparty_header
        else None
    )

    last_required = max(
        index
        for index in (date_index, amount_index, counterparty_index)
        if index is not None
    )
    transactions: list[ParsedTransaction] = []
    for row in body:
        if not any(cell.strip() for cell in row):
            continue
        if len(row) <= last_required:
            raise AdapterExecutionError(
                "statement row is shorter than the declared column mapping",
                bank_id=adapter.bank_id,
                config_field="column_mapping",
            )
        counterparty = (
            row[counterparty_index].strip() if counterparty_index is not None else None
        )
        try:
            parsed_date = _parse_date(row[date_index], adapter)
        except AdapterExecutionError as exc:
            exc.bind_context(config_field="date_format")
            raise
        try:
            parsed_amount = parse_amount(row[amount_index], adapter.number_format)
        except AdapterExecutionError as exc:
            exc.bind_context(config_field="number_format")
            raise
        transactions.append(
            ParsedTransaction(
                date=parsed_date,
                amount=parsed_amount,
                counterparty=counterparty or None,
            )
        )
    return tuple(transactions), balance


def _check_password_reference(
    adapter: BankAdapterConfig, resolver: PasswordResolver | None
) -> None:
    """Prove that a declared password reference resolves, without keeping it.

    The resolved secret is discarded immediately; only its presence is checked.
    Its value is never logged, returned, or placed in an exception message.
    """
    if adapter.password_reference is None:
        return
    resolver = resolver or default_password_resolver()
    ref = adapter.password_reference
    if resolver.resolve(ref.store, ref.key) is None:
        raise AdapterExecutionError(
            "declaration references an open password that the resolver does not hold",
            bank_id=adapter.bank_id,
            config_field="password_reference",
        )


def _check_declared_engines(
    adapter: BankAdapterConfig, password_resolver: PasswordResolver | None
) -> None:
    """Validate declared engine requirements before parsing."""
    if adapter.ocr.enabled and _OCR_ENGINE is None:
        raise AdapterExecutionError(
            "declaration requires OCR, but no OCR engine is available",
            bank_id=adapter.bank_id,
            config_field="ocr.enabled",
        )
    if adapter.zip_nesting > MAX_ZIP_NESTING:
        raise AdapterExecutionError(
            f"declared zip_nesting={adapter.zip_nesting} exceeds the maximum of "
            f"{MAX_ZIP_NESTING}",
            bank_id=adapter.bank_id,
            config_field="zip_nesting",
        )


def interpret(
    data: bytes,
    adapter: BankAdapterConfig,
    *,
    gate: PrivacyGate | None = None,
    password_resolver: PasswordResolver | None = None,
) -> ParsedStatement:
    """Parse ``data`` using ``adapter``'s declaration.

    Parsing is deny-by-default: without a :class:`PrivacyGate` proving that the
    feature is on and the privacy agreement accepted, nothing is parsed.

    Args:
        data: the statement file's bytes, held in memory only.
        adapter: the bank's declaration, already selected by the router.
        gate: proof that collection is permitted; absent means refused.
        password_resolver: optional resolver used to validate a password
            reference without ever echoing the resolved value.

    Raises:
        PrivacyGateError: the feature is off or consent is missing. Nothing
            was parsed.
        AdapterExecutionError: the declaration's pipeline cannot run, or the
            statement does not match the declaration.
    """
    if gate is None:
        raise PrivacyGateError("statement import is not enabled")
    gate.require_open()

    if len(data) > MAX_INPUT_BYTES:
        raise AdapterExecutionError(
            f"input of {len(data)} bytes exceeds the {MAX_INPUT_BYTES} byte limit",
            bank_id=adapter.bank_id,
            config_field="content_formats",
        )

    signal = sniff_magic(data)
    _check_password_reference(adapter, password_resolver)
    _check_declared_engines(adapter, password_resolver)
    if adapter.password_reference is not None and signal is not MagicSignal.PDF:
        raise AdapterExecutionError(
            "declaration requires an open password, but no decryption engine is available",
            bank_id=adapter.bank_id,
            config_field="password_reference",
        )

    try:
        transactions, balance = _transactions_for_signal(
            data, adapter, signal, depth=0, password_resolver=password_resolver
        )
    except (AdapterExecutionError, AdapterRoutingError) as exc:
        exc.bind_context(bank_id=adapter.bank_id)
        raise
    return ParsedStatement(
        source=StatementSource(
            bank_id=adapter.bank_id,
            content_formats=tuple(adapter.content_formats),
            magic_signal=signal.value,
            row_count=len(transactions),
        ),
        transactions=transactions,
        balance=balance,
    )


def _transactions_for_signal(
    data: bytes,
    adapter: BankAdapterConfig,
    signal: MagicSignal,
    depth: int,
    *,
    password_resolver: PasswordResolver | None = None,
) -> tuple[tuple[ParsedTransaction, ...], StatementBalance | None]:
    """Parse ``data`` into transactions and optional balance summary."""
    if signal is MagicSignal.ZIP:
        if "zip" not in adapter.content_formats:
            raise AdapterExecutionError(
                "file is a zip archive but the declaration does not declare zip",
                bank_id=adapter.bank_id,
                config_field="content_formats",
            )
        try:
            payloads = unpack_zip(
                data, depth=depth, allowed_nesting=adapter.zip_nesting
            )
        except AdapterExecutionError as exc:
            # Nesting/expansion limits point at the declaration's nesting policy;
            # an unreadable archive is a content-format problem, not a nesting one.
            exc.bind_context(
                config_field=(
                    "zip_nesting"
                    if "nested" in exc.base_message or "budget" in exc.base_message
                    else "content_formats"
                )
            )
            raise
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
        member_balances: list[StatementBalance | None] = []
        for payload in payloads:
            try:
                member_signal = sniff_magic(payload)
            except AdapterRoutingError as exc:
                exc.bind_context(bank_id=adapter.bank_id)
                raise
            member, member_balance = _transactions_for_signal(
                payload, adapter, member_signal, depth + 1,
                password_resolver=password_resolver,
            )
            transactions.extend(member)
            member_balances.append(member_balance)
        # Statement-level totals cannot be combined across separate statements;
        # only a single-member archive carries a meaningful summary.
        balance = member_balances[0] if len(member_balances) == 1 else None
        return tuple(transactions), balance

    fmt: ContentFormat = SIGNAL_TO_FORMAT[signal]
    if fmt not in adapter.content_formats:
        raise AdapterExecutionError(
            f"file is {fmt} but the declaration does not declare it",
            bank_id=adapter.bank_id,
            config_field="content_formats",
        )
    try:
        rows = _rows_for_format(
            data, adapter, fmt, password_resolver=password_resolver
        )
    except AdapterExecutionError as exc:
        exc.bind_context(config_field="content_formats")
        raise
    return _transactions_from_rows(rows, adapter)
