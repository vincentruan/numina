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

import hashlib
import io
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Protocol, cast

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from apps.backend.app.services.bank_statement.errors import AdapterRoutingError
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import (
    ParsedStatement,
    interpret,
)
from apps.backend.app.services.bank_statement.registry import (
    BankAdapterConfig,
    default_registry_dir,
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


class AttachmentSource(Protocol):
    """Read-only source of statement attachments (mailbox in production)."""

    def fetch(self) -> list[Attachment]: ...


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
    configs = load_registry(default_registry_dir())
    adapter = route_adapter(content, headers or EmailHeaders(), configs)
    parsed = interpret(content, adapter, gate=gate)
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
            data = scanned_pdf_handler(pages)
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
    except Exception as exc:
        logger.warning("PDF in-memory render failed: %s", exc)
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


async def parse_image_pdf_via_agent(
    data: bytes | bytearray,
    family_id: int | str,
    *,
    user_id: int | str | None = None,
    client: object | None = None,
) -> dict:
    """Arm (a): render PDF pages in memory and ask the agent to OCR them inline.

    The pages travel as base64 in the request body; no sandbox file or temp
    file is created. The agent OCRs them with the family's vision model and
    returns the standard synchronous parse JSON.
    """
    pages_b64 = render_pdf_pages_base64(data)
    if not pages_b64:
        raise AttachmentValidationError("PDF has no renderable pages")
    from apps.backend.app.services.agent_client import AgentClient

    agent = client or AgentClient(family_id, user_id=user_id, timeout=120.0)
    response = await agent.post(  # type: ignore[attr-defined]
        "/import/parse", json={"text": "", "images_b64": pages_b64}
    )
    response.raise_for_status()
    return response.json()  # type: ignore[no-any-return]


def clear_pages(pages: Iterable[bytearray]) -> None:
    """Clear rendered page buffers."""
    for page in pages:
        page.clear()


__all__ = [
    "Attachment",
    "AttachmentSource",
    "AttachmentValidationError",
    "LedgerEntry",
    "ProcessOutcome",
    "StatementData",
    "attachment_sha256",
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
    "validate_attachment",
]
