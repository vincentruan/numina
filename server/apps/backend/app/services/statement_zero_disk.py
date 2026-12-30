"""Zero-disk processing pipeline for email-sourced statement attachments.

The attachment bytes live in memory only. They are validated (size, magic
bytes, MIME), hashed, deduplicated per family against the hash-only ledger,
parsed in memory, and destroyed in a ``finally`` on every path — success,
failure, or cancellation. Nothing in this module writes a file: the guarantee
is that no file was ever created, not that one was deleted afterwards.

The only durable record of an attachment is a ``StatementHashLedger`` row:
source filename, SHA-256, MIME, IMAP uidvalidity/uid, and consent version.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from typing import Any, Protocol, cast

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from apps.backend.app.services.bank_statement.errors import (
    AdapterExecutionError,
    AdapterRoutingError,
)
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import (
    ParsedStatement,
    interpret,
)
from apps.backend.app.services.bank_statement.password_resolver import (
    default_password_resolver,
)
from apps.backend.app.services.bank_statement.registry import (
    BankAdapterConfig,
    default_registry_dir,
    load_custom_registry,
    load_registry,
)
from apps.backend.app.services.bank_statement.router import (
    EmailHeaders,
    route_adapter,
    sniff_magic,
)
from apps.backend.app.services.bank_statement.taxonomy import MagicSignal
from apps.backend.app.services.statement_limits import (
    MAX_EXCEL_BYTES,
    MAX_IMAGE_BYTES,
    MAX_RENDERED_PAGES,
    MIN_CHARS_PER_PAGE_FOR_VISION,
)
from packages.core.logging import get_logger
from packages.db.models.statement_hash_ledger import StatementHashLedger

logger = get_logger(__name__)

_ALLOWED_MIME: dict[MagicSignal, frozenset[str]] = {
    MagicSignal.PDF: frozenset({"application/pdf"}),
    MagicSignal.CSV: frozenset({"text/csv", "application/csv"}),
    MagicSignal.XLSX: frozenset(
        {
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-excel",
        }
    ),
    MagicSignal.ZIP: frozenset({"application/zip", "application/x-zip-compressed"}),
}
_TABLE_SIGNALS = frozenset({MagicSignal.CSV, MagicSignal.XLSX})


class AttachmentValidationError(RuntimeError):
    """The attachment does not pass size / magic-byte / MIME validation."""


class AsyncAgentClient(Protocol):
    """Minimal async client contract for backend → agent calls."""

    async def post(
        self,
        endpoint: str,
        json: Any = None,
        data: Any = None,
        **kwargs: Any,
    ) -> Any: ...


@dataclass
class Attachment:
    """One fetched attachment, held in memory as a mutable buffer.

    ``from_header`` / ``subject_header`` are used only for local adapter
    routing (the registry disambiguates twin PDF adapters by sender/subject);
    they are never sent to a model, persisted, or logged.
    """

    filename: str
    content: bytearray = field(repr=False)
    mime: str
    uidvalidity: int
    uid: int
    from_header: str | None = None
    subject_header: str | None = None

    def destroy(self) -> None:
        """Clear the in-memory buffer (best-effort memory hygiene)."""
        self.content.clear()


@dataclass(frozen=True)
class LedgerEntry:
    family_id: int
    source_filename: str
    file_hash_sha256: str
    mime: str
    imap_uidvalidity: int
    imap_uid: int
    consent_version: str


@dataclass(frozen=True)
class StatementData:
    """Parsed statement handed to the staging callback (no raw bytes)."""

    source_filename: str
    file_hash: str
    bank: str
    opening_balance: object
    closing_balance: object
    transactions: tuple[dict, ...]
    statement_date: object = None


@dataclass(frozen=True)
class ProcessOutcome:
    duplicate: bool
    parsed: ParsedStatement | None = None
    ledger_entry: LedgerEntry | None = None
    stage_result: dict = field(default_factory=dict)


StageCallback = Callable[[StatementData], dict]


def attachment_sha256(attachment: Attachment) -> str:
    """SHA-256 of the in-memory attachment bytes."""
    return hashlib.sha256(attachment.content).hexdigest()


def validate_attachment(attachment: Attachment) -> MagicSignal:
    """Validate size, magic bytes, and MIME consistency in memory.

    Raises:
        AttachmentValidationError: empty input, oversized file, unrecognised
            magic bytes, or a declared MIME that contradicts the bytes.
    """
    filename = attachment.filename
    if not filename:
        raise AttachmentValidationError("attachment is missing a filename")
    if len(filename) > 500:
        raise AttachmentValidationError("attachment filename is too long")
    if any(ch in filename for ch in ("/", "\\", "\n", "\r", "\x00")):
        raise AttachmentValidationError("attachment filename has invalid characters")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in filename):
        raise AttachmentValidationError("attachment filename has control characters")
    size = len(attachment.content)
    if size == 0:
        raise AttachmentValidationError("attachment is empty")
    try:
        signal = sniff_magic(cast(bytes, attachment.content))
    except AdapterRoutingError as exc:
        raise AttachmentValidationError(str(exc)) from exc
    limit = MAX_EXCEL_BYTES if signal in _TABLE_SIGNALS else MAX_IMAGE_BYTES
    if size > limit:
        raise AttachmentValidationError(
            f"attachment of {size} bytes exceeds the {limit} byte limit"
        )
    allowed = _ALLOWED_MIME.get(signal, frozenset())
    normalized_mime = attachment.mime.split(";", 1)[0].strip().lower()
    if normalized_mime not in allowed:
        raise AttachmentValidationError(
            f"MIME type {attachment.mime!r} does not match content {signal.value}"
        )
    return signal


def ledger_exists(db: Session, family_id: int, sha256: str) -> bool:
    """True when this family already processed a file with this SHA-256."""
    return (
        db.query(StatementHashLedger.id)
        .filter(
            StatementHashLedger.family_id == family_id,
            StatementHashLedger.file_hash_sha256 == sha256,
        )
        .first()
        is not None
    )


def record_ledger_entry(db: Session, entry: LedgerEntry) -> bool:
    """Insert the ledger row in a savepoint; False if it already exists."""
    row = StatementHashLedger(
        family_id=entry.family_id,
        source_filename=entry.source_filename,
        file_hash_sha256=entry.file_hash_sha256,
        mime=entry.mime,
        imap_uidvalidity=entry.imap_uidvalidity,
        imap_uid=entry.imap_uid,
        consent_version=entry.consent_version,
    )
    savepoint = db.begin_nested()
    try:
        db.add(row)
        db.flush()
    except IntegrityError:
        savepoint.rollback()
        if ledger_exists(db, entry.family_id, entry.file_hash_sha256):
            return False
        raise
    else:
        savepoint.commit()
    return True


def parse_attachment_bytes(
    content: bytes | bytearray,
    *,
    gate: PrivacyGate,
    headers: EmailHeaders | None = None,
) -> tuple[ParsedStatement, BankAdapterConfig]:
    """Route the bytes to a declarative adapter and parse them in memory."""
    configs = load_registry(default_registry_dir()) + load_custom_registry()
    adapter = route_adapter(content, headers or EmailHeaders(), configs)
    parsed = interpret(
        content,
        adapter,
        gate=gate,
        password_resolver=default_password_resolver(),
    )
    return parsed, adapter


def is_image_based_pdf(content: bytes | bytearray) -> bool:
    """True when a PDF has too little extractable text to be a table document."""
    import pdfplumber

    try:
        with pdfplumber.open(io.BytesIO(bytes(content))) as pdf:
            pages = [page.extract_text() or "" for page in pdf.pages]
            text = "\n".join(pages).strip()
            if not text:
                return True
            return len(text) / max(len(pages), 1) < MIN_CHARS_PER_PAGE_FOR_VISION
    except Exception:
        return False


def _transactions_dicts(parsed: ParsedStatement) -> tuple[dict, ...]:
    return tuple(
        {
            "posting_date": tx.date,
            "amount": tx.amount,
            "counterparty": tx.counterparty or "",
            "currency": "CNY",
            "notes": None,
        }
        for tx in parsed.transactions
    )


def process_attachment(
    db: Session,
    *,
    family_id: int,
    consent_version: str,
    attachment: Attachment,
    gate: PrivacyGate,
    stage: StageCallback,
    opening_balance: object = None,
    closing_balance: object = None,
    bank: str = "",
    statement_date: object = None,
    headers: EmailHeaders | None = None,
    scanned_pdf_handler: Callable[[list[bytearray]], StatementData] | None = None,
    prepare: Callable[[StatementData], StatementData | None] | None = None,
) -> ProcessOutcome:
    """Validate, dedup, parse, and stage one in-memory attachment.

    Bytes are cleared in ``finally`` whether parsing/staging succeeds or raises.
    A parse or validation failure propagates after cleanup and records nothing.
    A staging callback that raises rolls back nothing here (the caller owns the
    transaction); no ledger row is inserted because staging never returned.
    """
    pages: list[bytearray] = []
    try:
        signal = validate_attachment(attachment)
        sha256 = attachment_sha256(attachment)
        if ledger_exists(db, family_id, sha256):
            logger.info(
                "statement attachment deduped family=%s filename=%s",
                family_id,
                attachment.filename,
            )
            return ProcessOutcome(duplicate=True)

        routed_headers = headers or EmailHeaders(
            from_header=attachment.from_header,
            subject_header=attachment.subject_header,
        )
        parsed: ParsedStatement | None = None
        adapter: BankAdapterConfig | None = None
        if signal is MagicSignal.PDF and is_image_based_pdf(
            cast(bytes, attachment.content)
        ):
            if scanned_pdf_handler is None:
                raise AdapterRoutingError(
                    "scanned PDF statement requires an image parser",
                    magic_signal=MagicSignal.PDF.value,
                    reason="scanned PDF needs OCR",
                )
            pages = render_pdf_pages_in_memory(attachment.content)
            data = replace(
                scanned_pdf_handler(pages),
                source_filename=attachment.filename,
                file_hash=sha256,
            )
        else:
            parsed, adapter = parse_attachment_bytes(
                cast(bytes, attachment.content), gate=gate, headers=routed_headers
            )
            data = StatementData(
                source_filename=attachment.filename,
                file_hash=sha256,
                bank=bank or adapter.display_name,
                opening_balance=opening_balance,
                closing_balance=closing_balance,
                transactions=_transactions_dicts(parsed),
                statement_date=statement_date,
            )

        # Stage and ledger insert share one savepoint: a duplicate ledger
        # conflict rolls back the staged draft/isolation row too.
        if prepare is not None:
            prepared = prepare(data)
            if prepared is not None:
                data = prepared
        outer = db.begin_nested()
        try:
            stage_result = stage(data)
            ledger_entry: LedgerEntry | None = None
            if stage_result.get("staged") or stage_result.get("isolation_review_id"):
                ledger_entry = LedgerEntry(
                    family_id=family_id,
                    source_filename=attachment.filename,
                    file_hash_sha256=sha256,
                    mime=attachment.mime,
                    imap_uidvalidity=attachment.uidvalidity,
                    imap_uid=attachment.uid,
                    consent_version=consent_version,
                )
                if not record_ledger_entry(db, ledger_entry):
                    outer.rollback()
                    return ProcessOutcome(duplicate=True, parsed=parsed)
            outer.commit()
        except Exception:
            outer.rollback()
            raise
        return ProcessOutcome(
            duplicate=False,
            parsed=parsed,
            ledger_entry=ledger_entry,
            stage_result=stage_result,
        )
    finally:
        clear_pages(pages)
        attachment.destroy()


def render_pdf_pages_in_memory(data: bytes | bytearray) -> list[bytearray]:
    """Render the first ``MAX_RENDERED_PAGES`` pages of a PDF to JPEG bytes.

    Everything stays in memory: the caller receives raw JPEG buffers and can
    clear them after the vision parse. Returns an empty list on failure.
    """
    import pymupdf

    pages: list[bytearray] = []
    try:
        with pymupdf.open(stream=bytes(data), filetype="pdf") as doc:
            page_count = min(doc.page_count, MAX_RENDERED_PAGES)
            for index in range(page_count):
                pix = doc[index].get_pixmap(matrix=pymupdf.Matrix(2, 2))
                pages.append(bytearray(pix.tobytes("jpeg")))
                del pix
    except Exception:
        logger.exception("PDF in-memory render failed")
        for page in pages:
            page.clear()
        return []
    return pages


def encode_pages_base64(pages: Iterable[bytearray]) -> list[str]:
    """Base64-encode rendered page buffers for the agent's inline vision path."""
    import base64

    return [base64.b64encode(bytes(page)).decode("ascii") for page in pages]


def render_pdf_pages_base64(data: bytes | bytearray) -> list[str]:
    """Render PDF pages to in-memory JPEG and return base64 strings.

    Page buffers are cleared before returning; only the base64 strings handed
    to the agent survive, and the caller drops them after the request.
    """
    pages = render_pdf_pages_in_memory(data)
    try:
        return encode_pages_base64(pages)
    finally:
        clear_pages(pages)


async def _post_pages_to_agent(
    pages_b64: list[str],
    family_id: int | str,
    *,
    user_id: int | str | None = None,
    client: AsyncAgentClient | None = None,
) -> dict:
    """POST in-memory base64 pages to the agent's inline vision endpoint."""
    from apps.backend.app.services.agent_client import AgentClient

    agent: AsyncAgentClient = client or AgentClient(
        family_id, user_id=user_id, timeout=120.0
    )
    response = await agent.post(
        "/import/parse", json={"text": "", "images_b64": pages_b64}
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise AdapterExecutionError("agent OCR returned a non-object response")
    return payload


async def parse_image_pdf_via_agent(
    data: bytes | bytearray,
    family_id: int | str,
    *,
    user_id: int | str | None = None,
    client: AsyncAgentClient | None = None,
) -> dict:
    """Arm (a): render PDF pages in memory and ask the agent to OCR them inline.

    The pages travel as base64 in the request body; no sandbox file or temp
    file is created. Page base64 is cleared in ``finally``.
    """
    pages_b64 = render_pdf_pages_base64(data)
    try:
        if not pages_b64:
            raise AttachmentValidationError("PDF has no renderable pages")
        return await _post_pages_to_agent(
            pages_b64, family_id, user_id=user_id, client=client
        )
    finally:
        pages_b64.clear()


def _run_agent_call(coro_factory: Callable[[], Any]) -> Any:
    """Run an async agent call from sync code, safe inside a running loop."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro_factory())
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(lambda: asyncio.run(coro_factory())).result()


def statement_data_from_agent_result(
    result: dict,
    *,
    source_filename: str,
    file_hash: str,
    bank: str,
    opening_balance: object,
    closing_balance: object,
    statement_date: object = None,
) -> StatementData:
    """Map the agent's inline-OCR JSON into statement transactions.

    Accepts either a ``transactions`` list (date/amount/counterparty rows) or
    the import-parse ``items`` shape when items carry date + amount fields.
    """
    raw = result.get("transactions")
    if not isinstance(raw, list):
        raw = result.get("items")
    transactions: list[dict] = []
    if isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            posting_date = (
                item.get("posting_date")
                or item.get("transaction_date")
                or item.get("date")
            )
            amount = item.get("amount")
            if posting_date is None or amount is None:
                continue
            transactions.append(
                {
                    "posting_date": posting_date,
                    "amount": amount,
                    "counterparty": str(
                        item.get("counterparty")
                        or item.get("description")
                        or item.get("name")
                        or ""
                    ),
                    "currency": str(item.get("currency") or "CNY"),
                    "notes": item.get("notes"),
                }
            )
    if not transactions:
        raise AdapterExecutionError("agent OCR returned no statement transactions")
    return StatementData(
        source_filename=source_filename,
        file_hash=file_hash,
        bank=bank,
        opening_balance=opening_balance,
        closing_balance=closing_balance,
        transactions=tuple(transactions),
        statement_date=statement_date,
    )


def build_scanned_pdf_handler(
    *,
    family_id: int | str,
    user_id: int | str | None = None,
    bank: str = "",
    opening_balance: object = None,
    closing_balance: object = None,
    statement_date: object = None,
    agent_client: AsyncAgentClient | None = None,
) -> Callable[[list[bytearray]], StatementData]:
    """Build a sync scanned-PDF handler for the zero-disk pipeline.

    The handler base64-encodes the already-rendered in-memory pages, calls the
    agent inline vision OCR endpoint, converts the JSON into ``StatementData``,
    and clears the base64 list in ``finally``. It runs the async agent call in
    a worker thread when invoked from inside a running event loop.
    """

    def _handler(pages: list[bytearray]) -> StatementData:
        pages_b64 = encode_pages_base64(pages)
        try:
            result = _run_agent_call(
                lambda: _post_pages_to_agent(
                    pages_b64,
                    family_id,
                    user_id=user_id,
                    client=agent_client,
                )
            )
        finally:
            pages_b64.clear()
        return statement_data_from_agent_result(
            result,
            source_filename="",
            file_hash="",
            bank=bank,
            opening_balance=opening_balance,
            closing_balance=closing_balance,
            statement_date=statement_date,
        )

    return _handler


def clear_pages(pages: Iterable[bytearray]) -> None:
    """Clear rendered page buffers."""
    for page in pages:
        page.clear()


__all__ = [
    "Attachment",
    "AttachmentValidationError",
    "LedgerEntry",
    "ProcessOutcome",
    "StatementData",
    "attachment_sha256",
    "build_scanned_pdf_handler",
    "clear_pages",
    "encode_pages_base64",
    "is_image_based_pdf",
    "ledger_exists",
    "parse_attachment_bytes",
    "parse_image_pdf_via_agent",
    "process_attachment",
    "record_ledger_entry",
    "render_pdf_pages_base64",
    "render_pdf_pages_in_memory",
    "statement_data_from_agent_result",
    "validate_attachment",
]
