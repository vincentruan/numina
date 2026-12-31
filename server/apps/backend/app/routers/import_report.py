"""Multi-format intelligent import endpoints.

- POST /api/v1/import/parse        — Upload any supported file, returns preview
- POST /api/v1/import/confirm      — Confirm import (multi-model: Asset + Liability)
- POST /api/v1/import/confirm-via-agent — Confirm via MCP batch tools (legacy)
- GET  /api/v1/import/history      — Recent import history
- POST /api/v1/import/rollback/{id} — Rollback a committed import
"""

import csv
import hashlib
import io
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Literal

import httpx
import pdfplumber
import pymupdf
from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import case
from sqlalchemy.orm import Session

from apps.backend.app.auth.deps import require_adult, require_owner
from apps.backend.app.constants.statement_tags import (
    CURRENT_CONSENT_VERSION,
    normalize_cost_tag_input,
    validate_confidence,
    validate_cost_tag_label,
    validate_cost_tag_priority,
    validate_cost_tag_scores,
)
from apps.backend.app.database import get_db
from apps.backend.app.errors import AppError, ErrorCode
from apps.backend.app.models.asset import Asset
from apps.backend.app.models.category import Category
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.liability import Liability
from apps.backend.app.models.statement_import import (
    StatementImportPreference,
    StatementIsolationReview,
)
from apps.backend.app.models.statement_transaction import StatementTransaction
from apps.backend.app.models.user import User
from apps.backend.app.schemas.base import SnowflakeBase, coerce_money_str
from apps.backend.app.services.agent_client import AgentClient
from apps.backend.app.services.statement_import import (
    confirm_statement_items,
    get_preference,
    revalidate_isolation_draft,
)
from apps.backend.app.services.statement_limits import (
    MAX_EXCEL_BYTES,
    MAX_IMAGE_BYTES,
    MAX_RENDERED_PAGES,
    MIN_CHARS_PER_PAGE_FOR_VISION,
)
from packages.core.logging import get_logger
from packages.db.models.statement_hash_ledger import StatementHashLedger

router = APIRouter(prefix="/import", tags=["import"])
logger = get_logger(__name__)

# R1 / KTD5: split file size limits by type.
_MAX_IMAGE_BYTES = MAX_IMAGE_BYTES
_MAX_EXCEL_BYTES = MAX_EXCEL_BYTES

# Image-based PDF detection threshold (chars/page).
_MIN_CHARS_PER_PAGE_FOR_VISION = MIN_CHARS_PER_PAGE_FOR_VISION
_MAX_RENDERED_PAGES = MAX_RENDERED_PAGES

# Supported MIME types (R1).
_SUPPORTED_IMAGE_TYPES = {"image/png", "image/jpeg"}
_SUPPORTED_PDF_TYPES = {"application/pdf"}
_SUPPORTED_EXCEL_TYPES = {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.xlsx",
    "application/vnd.ms-excel",
    "text/csv",
}
# Extension fallback when content-type is unreliable.
_EXCEL_EXTENSIONS = {".xlsx", ".xls", ".csv"}

# Rollback window (R24).
_ROLLBACK_WINDOW_DAYS = 30


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _detect_format(filename: str | None, content_type: str | None) -> str:
    """Detect file format from content-type with extension fallback.

    Returns one of: "image", "pdf", "excel", "csv".
    Raises IMPORT_PDF_UNREADABLE if format is unsupported.
    """
    if content_type in _SUPPORTED_IMAGE_TYPES:
        return "image"
    if content_type in _SUPPORTED_PDF_TYPES:
        return "pdf"
    if content_type in _SUPPORTED_EXCEL_TYPES:
        if content_type == "text/csv":
            return "csv"
        return "excel"

    # Fallback: check file extension.
    ext = Path(filename or "").suffix.lower()
    if ext in {".png", ".jpg", ".jpeg"}:
        return "image"
    if ext == ".pdf":
        return "pdf"
    if ext == ".csv":
        return "csv"
    if ext in _EXCEL_EXTENSIONS:
        return "excel"

    raise AppError(ErrorCode.IMPORT_PDF_UNREADABLE)


def _compute_file_hash(data: bytes) -> str:
    """Compute SHA-256 hash for duplicate detection (R13, R21)."""
    return hashlib.sha256(data).hexdigest()


def _validate_file_size(data: bytes, fmt: str) -> None:
    """Validate file size against format-specific limits (R1, KTD5)."""
    limit = _MAX_EXCEL_BYTES if fmt in ("excel", "csv") else _MAX_IMAGE_BYTES
    if len(data) > limit:
        raise AppError(ErrorCode.IMPORT_FILE_TOO_LARGE)


# Magic bytes for format validation (P1-9 security hardening).
_MAGIC_BYTES = {
    "image": [b"\x89PNG", b"\xff\xd8\xff"],  # PNG, JPEG
    "pdf": [b"%PDF"],
}


def _validate_magic_bytes(data: bytes, fmt: str) -> None:
    """Validate file magic bytes match the claimed format.

    Raises IMPORT_PDF_UNREADABLE if the file content doesn't match the expected format.
    Excel/CSV are not validated (ZIP/XML structures are complex to check via magic bytes).
    """
    if fmt not in _MAGIC_BYTES:
        return  # No magic byte check for excel/csv
    if len(data) < 4:
        raise AppError(ErrorCode.IMPORT_PDF_UNREADABLE)
    if not any(data.startswith(magic) for magic in _MAGIC_BYTES[fmt]):
        raise AppError(ErrorCode.IMPORT_PDF_UNREADABLE)


def _extract_excel_to_text(data: bytes, fmt: str) -> str:
    """Extract rows from Excel/CSV and serialize to structured text.

    Each row becomes a JSON-like line: {"col_a": val1, "col_b": val2, ...}.
    The agent classifies columns by content heuristics.
    """
    if fmt == "csv":
        text_data = data.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text_data))
        import itertools

        rows = list(itertools.islice(reader, 200))
    else:
        import openpyxl

        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            ws = wb.active
            if ws is None:
                return ""
            rows_list = list(ws.iter_rows(values_only=True))
            if not rows_list:
                return ""
            headers = [
                str(c) if c is not None else f"col_{i}"
                for i, c in enumerate(rows_list[0])
            ]
            rows = []
            for row in rows_list[1:]:
                rows.append(dict(zip(headers, row, strict=False)))
        finally:
            wb.close()

    if not rows:
        return ""

    import json

    lines = [json.dumps(row, ensure_ascii=False, default=str) for row in rows[:200]]
    return "\n".join(lines)


def _extract_pdf_text(data: bytes) -> str:
    """从 PDF 字节提取纯文本；扫描件/图片 PDF 返回空字符串。"""
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            pages = [page.extract_text() or "" for page in pdf.pages]
        return "\n".join(pages).strip()
    except Exception:
        return ""


def _is_image_based_pdf(data: bytes, text: str) -> bool:
    """检测 PDF 是否为图片型（扫描件）。"""
    if text and len(text.strip()) >= 200:
        try:
            with pymupdf.open(stream=data, filetype="pdf") as doc:
                page_count = doc.page_count or 1
            return len(text.strip()) / page_count < _MIN_CHARS_PER_PAGE_FOR_VISION
        except Exception:
            return False
    return True


def _render_pdf_pages_to_base64(data: bytes) -> list[str]:
    """Render the first ``_MAX_RENDERED_PAGES`` PDF pages to in-memory base64 JPEGs."""
    import base64

    pages: list[str] = []
    try:
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            page_count = min(doc.page_count, _MAX_RENDERED_PAGES)
            if doc.page_count > _MAX_RENDERED_PAGES:
                logger.warning(
                    "[parse] PDF has %d pages, rendering only first %d",
                    doc.page_count,
                    _MAX_RENDERED_PAGES,
                )
            for i in range(page_count):
                pix = doc[i].get_pixmap(matrix=pymupdf.Matrix(2, 2))
                pages.append(base64.b64encode(pix.tobytes("jpeg")).decode("ascii"))
    except Exception as e:
        logger.error("[parse] PDF page render failed err=%s", e, exc_info=True)
        return []
    return pages


async def _call_agent_parse(
    text: str,
    family_id: str,
    thread_id: str | None = None,
    image_paths: list[str] | None = None,
    images_b64: list[str] | None = None,
) -> dict:
    """调用 Agent 微服务解析文本/图片，返回原始 dict。"""
    agent_client = AgentClient(family_id, timeout=120.0)
    payload: dict = {"text": text}
    if thread_id:
        payload["thread_id"] = thread_id
    if image_paths:
        payload["image_paths"] = image_paths
    if images_b64:
        payload["images_b64"] = images_b64
    resp = await agent_client.post("/import/parse", json=payload)
    resp.raise_for_status()
    return resp.json()  # type: ignore[no-any-return]


def _match_asset(name: str, family_id: str, db: Session) -> Asset | None:
    """按名称匹配现有资产（精确 > 模糊，同家庭内）。"""
    asset = (
        db.query(Asset)
        .filter(
            Asset.family_id == family_id,
            Asset.name == name,
            Asset.is_archived.is_(False),
        )
        .first()
    )
    if asset:
        return asset
    assets = (
        db.query(Asset)
        .filter(Asset.family_id == family_id, Asset.is_archived.is_(False))
        .all()
    )
    for a in assets:
        if name in a.name or a.name in name:
            return a
    return None


def _resolve_category_id(category_hint: str, db: Session) -> str | None:
    """按 category_hint 查找系统分类 ID。"""
    cat = db.query(Category).filter(Category.name == category_hint).first()
    return str(cat.id) if cat else None


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class CostTagItem(BaseModel):
    """One selected cost tag: verbatim label + priority + confidence."""

    tag: str
    priority: int
    confidence: float

    @field_validator("tag", mode="before")
    @classmethod
    def _check_tag(cls, value: object) -> str:
        return validate_cost_tag_label(value)

    @field_validator("priority", mode="before")
    @classmethod
    def _check_priority(cls, value: object) -> int:
        return validate_cost_tag_priority(value)

    @field_validator("confidence", mode="before")
    @classmethod
    def _check_confidence(cls, value: object) -> float:
        return validate_confidence(value)


class _CostTagPayload(BaseModel):
    """Shared cost-tag fields and boundary validation for preview/confirm items."""

    cost_tag: list[CostTagItem | str] = Field(default_factory=list)
    cost_tag_scores: dict[str, float] | None = None

    @field_validator("cost_tag_scores", mode="before")
    @classmethod
    def _check_cost_tag_scores(cls, value: object) -> object:
        if value is None:
            return None
        validate_cost_tag_scores(value)
        return value

    @model_validator(mode="after")
    def _check_cost_tag_dimension(self) -> "_CostTagPayload":
        raw = [
            entry.model_dump() if isinstance(entry, CostTagItem) else entry
            for entry in self.cost_tag
        ]
        normalize_cost_tag_input(raw, self.cost_tag_scores)
        return self


class ImportPreviewItem(_CostTagPayload):
    temp_id: str
    name: str
    target_model: str = "asset"  # "asset" | "liability" (R5)
    asset_type: str = "financial"
    category_hint: str = ""
    current_value: float | None = None
    purchase_price: float | None = None  # Shopping receipt: purchase price
    currency: str = "CNY"
    quantity: float | None = None
    notes: str | None = None
    source_platform: str | None = (
        None  # Shopping receipt: platform name (闲鱼/淘宝 etc.)
    )
    purchase_date: str | None = None  # Shopping receipt: purchase date YYYY-MM-DD
    matched_asset_id: str | None = None
    matched_asset_name: str | None = None
    action: str = "create"  # "update" | "create"
    warning: str | None = None
    confidence: float | None = None  # R7: 0.0–1.0
    # Liability-specific fields (R6)
    original_amount: float | None = None
    remaining_amount: float | None = None
    monthly_payment: float | None = None
    interest_rate: float | None = None
    liability_category: str | None = None  # mortgage/car_loan/credit_card/other
    # Statement transaction fields (target_model == "statement_transaction")
    bank: str | None = None
    posting_date: str | None = None  # YYYY-MM-DD
    amount: str | None = None  # signed decimal string: positive in, negative out
    counterparty: str | None = None
    is_duplicate: bool = False


class ImportPreview(BaseModel):
    source: str
    report_date: str | None
    items: list[ImportPreviewItem]
    message: str | None = None  # R7a: guidance when zero items
    draft_id: str | None = None  # Draft import ID for tracking


class ConfirmItem(_CostTagPayload):
    temp_id: str
    name: str
    target_model: str = "asset"  # "asset" | "liability"
    asset_type: str = "financial"
    category_hint: str = ""
    current_value: float | None = None
    purchase_price: float | None = None  # Shopping receipt: purchase price
    currency: str = "CNY"
    quantity: float | None = None
    notes: str | None = None
    source_platform: str | None = None  # Shopping receipt: platform name
    purchase_date: str | None = None  # Shopping receipt: purchase date YYYY-MM-DD
    matched_asset_id: str | None = None
    action: str = "create"  # "update" | "create"
    # Liability-specific fields (R6)
    original_amount: float | None = None
    remaining_amount: float | None = None
    monthly_payment: float | None = None
    interest_rate: float | None = None
    liability_category: str | None = None
    # Statement transaction fields (target_model == "statement_transaction").
    # ``amount`` is Decimal so the exact value survives the round trip.
    bank: str | None = None
    posting_date: str | None = None
    amount: Decimal | None = None
    counterparty: str | None = None


class ConfirmRequest(BaseModel):
    items: list[ConfirmItem]
    draft_id: str | None = None  # Link back to draft_imports record
    opening_balance: str | None = None
    closing_balance: str | None = None


class ConfirmResultItem(BaseModel):
    temp_id: str
    status: str  # "created" | "updated" | "skipped" | "duplicate" | "error"
    id: int | None = None  # serialized to str by EnvelopeResponse
    name: str | None = None
    error: str | None = None


class ConfirmResponse(BaseModel):
    updated: int = 0
    created: int = 0
    skipped: int = 0
    items: list[ConfirmResultItem] = []


class StatementPreferenceResponse(SnowflakeBase):
    enabled: bool = False
    consent_version: str | None = None
    consented_at: str | None = None
    consented_by_id: int | None = None
    revoked_at: str | None = None


class StatementPreferenceUpdate(BaseModel):
    enabled: bool
    consent_version: str | None = None


class IsolationReviewItem(SnowflakeBase):
    id: int
    source_filename: str
    file_hash: str
    bank: str | None = None
    statement_date: str | None = None
    opening_balance: str | None = None
    closing_balance: str | None = None
    computed_balance: str | None = None
    deviation: str | None = None
    deviation_direction: Literal["above", "below", "exact"] | None = None
    currency: str | None = None
    reason: str | None = None
    diagnostic: dict | None = None
    status: str
    created_at: str


class IsolationReviewUpdate(BaseModel):
    status: Literal["dismissed"]


class HistoryItem(BaseModel):
    id: str
    source_filename: str
    source_format: str
    status: str
    item_count: int
    created_at: str
    can_rollback: bool = False


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.post("/parse", response_model=ImportPreview)
async def parse_file(
    file: UploadFile = File(...),
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Upload any supported file, extract content, call agent, return preview.

    R3: single unified /parse endpoint. Server-side format detection (R4).
    Creates a DraftImport record for tracking (R21).
    """
    family_id = str(current_user.family_id)
    filename = file.filename or "upload"

    # Detect format first (R4: conditional dispatch) — only needs metadata, not bytes.
    fmt = _detect_format(filename, file.content_type)

    # Check size before reading full content to avoid OOM on large uploads.
    limit = _MAX_EXCEL_BYTES if fmt in ("excel", "csv") else _MAX_IMAGE_BYTES
    if file.size is not None and file.size > limit:
        raise AppError(ErrorCode.IMPORT_FILE_TOO_LARGE)

    raw = await file.read()
    _validate_file_size(raw, fmt)
    _validate_magic_bytes(raw, fmt)
    file_hash = _compute_file_hash(raw)

    # Rendered pages / image bytes are held in memory only and sent inline to
    # the agent — never persisted to the family sandbox.
    text = ""
    images_b64: list[str] = []
    import base64

    # --- Format-specific extraction (KTD2: conditional dispatch) ---
    if fmt == "image":
        images_b64 = [base64.b64encode(raw).decode("ascii")]

    elif fmt == "pdf":
        # PDF: reuse existing extraction pipeline.
        text = _extract_pdf_text(raw)
        if _is_image_based_pdf(raw, text):
            images_b64 = _render_pdf_pages_to_base64(raw)
            if not images_b64:
                raise AppError(ErrorCode.IMPORT_PDF_UNREADABLE)
            text = text or ""
        if not text and not images_b64:
            raise AppError(ErrorCode.IMPORT_PDF_UNREADABLE)

    elif fmt in ("excel", "csv"):
        # Excel/CSV: serialize rows to structured text.
        text = _extract_excel_to_text(raw, fmt)
        if not text:
            raise AppError(ErrorCode.IMPORT_NO_ASSETS_FOUND)

    # --- Call agent ---
    try:
        agent_result = await _call_agent_parse(
            text,
            family_id,
            images_b64=images_b64 or None,
        )
    except httpx.TimeoutException as e:
        raise AppError(ErrorCode.IMPORT_AGENT_TIMEOUT) from e
    except Exception as e:
        logger.exception("Agent parse failed")
        raise AppError(ErrorCode.AI_SERVICE_UNAVAILABLE) from e

    raw_items: list[dict] = agent_result.get("items", [])

    # Build preview items with target_model + confidence.
    preview_items: list[ImportPreviewItem] = []
    for raw_item in raw_items:
        item_name = (
            raw_item.get("name") or raw_item.get("code") or raw_item.get("asset_name")
        )
        if not item_name:
            continue

        target_model = raw_item.get("target_model", "asset")
        confidence = raw_item.get("confidence")
        current_value = raw_item.get("current_value") or raw_item.get("market_value")
        purchase_price = raw_item.get("purchase_price")
        source_platform = raw_item.get("source_platform") or None
        purchase_date = raw_item.get("purchase_date") or None
        asset_type = raw_item.get("asset_type", "financial")

        # For physical assets from receipts: use purchase_price as value signal.
        effective_value = (
            current_value
            if asset_type != "physical"
            else (purchase_price or current_value)
        )

        # Asset matching (only for target_model=asset).
        matched_asset_id = None
        matched_asset_name = None
        action = "create"
        warning = None

        if target_model == "asset":
            matched = _match_asset(item_name, str(current_user.family_id), db)
            if matched:
                matched_asset_id = str(matched.id)
                matched_asset_name = matched.name
                action = "update"
            if effective_value is None:
                warning = "amount_not_recognized"

        preview_items.append(
            ImportPreviewItem(
                temp_id=f"tmp_{uuid.uuid4().hex[:8]}",
                name=item_name,
                target_model=target_model,
                asset_type=asset_type,
                category_hint=raw_item.get("category_hint", ""),
                current_value=current_value,
                purchase_price=purchase_price,
                currency=raw_item.get("currency", "CNY"),
                quantity=raw_item.get("quantity"),
                notes=raw_item.get("notes"),
                source_platform=source_platform,
                purchase_date=purchase_date,
                matched_asset_id=matched_asset_id,
                matched_asset_name=matched_asset_name,
                action=action,
                warning=warning,
                confidence=confidence,
                # Liability fields (R6).
                original_amount=raw_item.get("original_amount"),
                remaining_amount=raw_item.get("remaining_amount"),
                monthly_payment=raw_item.get("monthly_payment"),
                interest_rate=raw_item.get("interest_rate"),
                liability_category=raw_item.get("category")
                or raw_item.get("liability_category"),
            )
        )

    # R7a: zero items → return with guidance message (not an error).
    message = None
    if not preview_items:
        message = "未在文件中识别到资产数据，请确认文件内容正确（支持金融账单、购物小票、PDF、截图、Excel、CSV）"

    # R21: create DraftImport record.
    draft = DraftImport(
        family_id=current_user.family_id,
        user_id=current_user.id,
        source_filename=filename,
        source_format=fmt,
        file_hash=file_hash,
        status="pending",
    )
    draft.set_parsed_items([item.model_dump() for item in preview_items])
    db.add(draft)
    db.flush()  # Get the draft.id.

    return ImportPreview(
        source=agent_result.get("source", ""),
        report_date=agent_result.get("report_date"),
        items=preview_items,
        message=message,
        draft_id=str(draft.id),
    )


# Keep backward-compatible alias for any callers still hitting /parse-pdf.
@router.post("/parse-pdf", response_model=ImportPreview)
async def parse_pdf_compat(
    file: UploadFile = File(...),
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Backward-compatible alias for /parse (PDF only)."""
    return await parse_file(file=file, current_user=current_user, db=db)


@router.post("/confirm", response_model=ConfirmResponse)
def confirm_import(
    req: ConfirmRequest,
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Confirm import: create/update Assets and Liabilities, update draft.

    R13: routes creates through MCP batch tools, updates through direct DB.
    R15: returns per-item results.
    R22: updates draft_import status to "committed".
    """
    result_items: list[ConfirmResultItem] = []
    stats = {"updated": 0, "created": 0, "skipped": 0}

    # Split items by target_model and action.
    asset_creates = [
        i for i in req.items if i.target_model == "asset" and i.action == "create"
    ]
    liability_creates = [
        i for i in req.items if i.target_model == "liability" and i.action == "create"
    ]
    statement_items = [
        i for i in req.items if i.target_model == "statement_transaction"
    ]
    # Manual statement confirmation must satisfy the same balance invariant as
    # the automated staging path: opening + credit - debit == closing.
    from apps.backend.app.services.statement_import import validate_balance

    if statement_items and req.closing_balance is not None:
        opening = req.opening_balance
        closing = req.closing_balance
        balance = validate_balance(
            opening,
            [{"amount": i.amount} for i in statement_items if i.amount is not None],
            closing,
        )
        if not balance.balanced:
            raise AppError(ErrorCode.STATEMENT_BALANCE_UNBALANCED)
    # Only asset updates are supported (liability matching is not implemented in /parse).
    updates = [
        i
        for i in req.items
        if i.target_model == "asset" and i.action == "update" and i.matched_asset_id
    ]

    # --- Asset updates (direct DB write) ---
    for item in updates:
        # Asset update.
        asset = (
            db.query(Asset)
            .filter(
                Asset.id == item.matched_asset_id,
                Asset.family_id == current_user.family_id,
            )
            .first()
        )
        if asset:
            asset.current_value = (
                Decimal(str(item.current_value))
                if item.current_value is not None
                else None
            )
            if item.currency:
                asset.currency = item.currency
            if item.notes:
                asset.notes = item.notes
            stats["updated"] += 1
            result_items.append(
                ConfirmResultItem(
                    temp_id=item.temp_id,
                    status="updated",
                    id=asset.id,
                    name=asset.name,
                )
            )
        else:
            stats["skipped"] += 1
            result_items.append(
                ConfirmResultItem(
                    temp_id=item.temp_id,
                    status="error",
                    error="资产记录不存在",
                )
            )

    # --- Asset creates (direct DB write via _resolve_category_id) ---
    created_asset_ids: list[str] = []
    for item in asset_creates:
        try:
            category_id = _resolve_category_id(item.category_hint, db)
            if category_id is None:
                stats["skipped"] += 1
                result_items.append(
                    ConfirmResultItem(
                        temp_id=item.temp_id,
                        status="skipped",
                        error=f"未知分类: {item.category_hint}",
                    )
                )
                continue
            # Determine effective value: physical assets use purchase_price,
            # financial assets use current_value.
            effective_value = (
                item.purchase_price
                if item.asset_type == "physical"
                else item.current_value
            )
            # Build notes: append source_platform for physical assets.
            notes_parts = []
            if item.notes:
                notes_parts.append(item.notes)
            if item.source_platform:
                notes_parts.append(f"来源: {item.source_platform}")
            combined_notes = "; ".join(notes_parts) if notes_parts else None
            # Parse purchase_date if provided.
            purchase_date = None
            if item.purchase_date:
                from datetime import date as _date

                try:
                    purchase_date = _date.fromisoformat(item.purchase_date)
                except (ValueError, TypeError):
                    purchase_date = None

            new_asset = Asset(
                user_id=current_user.id,
                family_id=current_user.family_id,
                category_id=category_id,
                name=item.name,
                asset_type=item.asset_type,
                current_value=effective_value,
                purchase_price=effective_value,
                purchase_date=purchase_date,
                currency=item.currency,
                notes=combined_notes,
                status="in_use",
            )
            db.add(new_asset)
            db.flush()
            created_asset_ids.append(str(new_asset.id))
            stats["created"] += 1
            result_items.append(
                ConfirmResultItem(
                    temp_id=item.temp_id,
                    status="created",
                    id=new_asset.id,
                    name=new_asset.name,
                )
            )
        except Exception as e:
            stats["skipped"] += 1
            result_items.append(
                ConfirmResultItem(
                    temp_id=item.temp_id,
                    status="error",
                    error=str(e),
                )
            )

    # --- Liability creates (direct DB write) ---
    created_liability_ids: list[str] = []
    for item in liability_creates:
        try:
            new_liability = Liability(
                user_id=current_user.id,
                family_id=current_user.family_id,
                category=item.liability_category or "other",
                name=item.name,
                original_amount=Decimal(str(item.original_amount))
                if item.original_amount is not None
                else Decimal("0"),
                remaining_amount=Decimal(str(item.remaining_amount))
                if item.remaining_amount is not None
                else Decimal("0"),
                monthly_payment=Decimal(str(item.monthly_payment))
                if item.monthly_payment is not None
                else None,
                interest_rate=item.interest_rate,
                currency=item.currency,
                notes=item.notes,
            )
            db.add(new_liability)
            db.flush()
            created_liability_ids.append(str(new_liability.id))
            stats["created"] += 1
            result_items.append(
                ConfirmResultItem(
                    temp_id=item.temp_id,
                    status="created",
                    id=new_liability.id,
                    name=new_liability.name,
                )
            )
        except Exception as e:
            stats["skipped"] += 1
            result_items.append(
                ConfirmResultItem(
                    temp_id=item.temp_id,
                    status="error",
                    error=str(e),
                )
            )

    # --- Statement transactions ---
    # Resolve the draft up front, family-scoped: a draft_id belonging to
    # another family must never be linked onto this family's ledger rows.
    draft = None
    draft_id_int: int | None = None
    if req.draft_id:
        try:
            draft_id_int = int(req.draft_id)
        except ValueError:
            draft_id_int = None
    if draft_id_int is not None:
        draft = (
            db.query(DraftImport)
            .filter(
                DraftImport.id == draft_id_int,
                DraftImport.family_id == current_user.family_id,
            )
            .first()
        )
        if draft is None:
            draft_id_int = None

    # Dedup is owned by UNIQUE(family_id, fingerprint); the service inserts
    # each row in its own savepoint so a duplicate is reported and skipped
    # without aborting the rest of the batch.
    created_statement_ids, statement_results = confirm_statement_items(
        db,
        current_user.family_id,
        draft_id_int,
        [item.model_dump() for item in statement_items],
    )
    for result in statement_results:
        if result["status"] == "created":
            stats["created"] += 1
        else:
            stats["skipped"] += 1
        result_items.append(ConfirmResultItem(**result))

    db.commit()

    # R22: update DraftImport status to "committed".
    if draft is not None:
        all_ids = (
            created_asset_ids
            + created_liability_ids
            + [str(row_id) for row_id in created_statement_ids]
        )
        draft.status = "committed"
        draft.set_committed_record_ids(all_ids)
        db.commit()

    return ConfirmResponse(
        updated=stats["updated"],
        created=stats["created"],
        skipped=stats["skipped"],
        items=result_items,
    )


@router.post("/confirm-via-agent")
async def confirm_import_via_agent(
    req: ConfirmRequest,
    current_user: User = Depends(require_adult),
):
    """C1 直接写入流程（legacy）：用户确认后由 agent 调 import_assets_batch MCP 工具写库。"""
    from apps.backend.app.database import SessionLocal

    updated = 0
    update_items = [
        item for item in req.items if item.action == "update" and item.matched_asset_id
    ]
    if update_items:
        with SessionLocal() as db:
            for item in update_items:
                asset = (
                    db.query(Asset)
                    .filter(
                        Asset.id == item.matched_asset_id,
                        Asset.family_id == current_user.family_id,
                    )
                    .first()
                )
                if asset:
                    asset.current_value = (
                        Decimal(str(item.current_value))
                        if item.current_value is not None
                        else None
                    )
                    if item.currency:
                        asset.currency = item.currency
                    if item.notes:
                        asset.notes = item.notes
                    updated += 1
            db.commit()

    create_items = [
        {
            "temp_id": item.temp_id,
            "name": item.name,
            "asset_type": item.asset_type,
            "category_hint": item.category_hint,
            "current_value": item.current_value,
            "currency": item.currency,
            "quantity": item.quantity,
            "notes": item.notes,
        }
        for item in req.items
        if item.action == "create"
    ]
    write_result: dict = {"created": 0, "skipped": 0, "items": []}
    if create_items:
        try:
            agent_client = AgentClient(
                str(current_user.family_id),
                user_id=str(current_user.id),
                timeout=120.0,
            )
            resp = await agent_client.post(
                "/import/parse",
                json={"text": "", "confirm_items": create_items},
            )
            resp.raise_for_status()
            agent_data = resp.json()
            wr = agent_data.get("write_result")
            if isinstance(wr, dict):
                write_result = wr
        except httpx.TimeoutException as e:
            raise AppError(ErrorCode.IMPORT_AGENT_TIMEOUT) from e
        except Exception as e:
            logger.exception("Agent confirm-via-agent failed")
            raise AppError(ErrorCode.AI_SERVICE_UNAVAILABLE) from e

    return {
        "updated": updated,
        "created": write_result.get("created", 0),
        "skipped": write_result.get("skipped", 0),
        "items": write_result.get("items", []),
    }


@router.get("/history", response_model=list[HistoryItem])
def import_history(
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """R23: return last 20 draft_imports records for the family."""
    drafts = (
        db.query(DraftImport)
        .filter(DraftImport.family_id == current_user.family_id)
        .order_by(DraftImport.created_at.desc())
        .limit(20)
        .all()
    )

    now = datetime.now(UTC)
    cutoff = now - timedelta(days=_ROLLBACK_WINDOW_DAYS)

    items: list[HistoryItem] = []
    for d in drafts:
        parsed = d.get_parsed_items()
        can_rollback = (
            d.status == "committed"
            and d.created_at is not None
            and d.created_at.replace(tzinfo=UTC) > cutoff
        )
        items.append(
            HistoryItem(
                id=str(d.id),
                source_filename=d.source_filename,
                source_format=d.source_format,
                status=d.status,
                item_count=len(parsed),
                created_at=d.created_at.isoformat() if d.created_at else "",
                can_rollback=can_rollback,
            )
        )
    return items


def _preference_response(
    preference: StatementImportPreference | None,
) -> StatementPreferenceResponse:
    if preference is None:
        return StatementPreferenceResponse()
    return StatementPreferenceResponse(
        enabled=preference.enabled,
        consent_version=preference.consent_version,
        consented_at=preference.consented_at.isoformat()
        if preference.consented_at
        else None,
        consented_by_id=preference.consented_by,
        revoked_at=preference.revoked_at.isoformat() if preference.revoked_at else None,
    )


@router.get("/preference", response_model=StatementPreferenceResponse)
def read_statement_preference(
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Read the family's opt-in and consent state."""
    return _preference_response(get_preference(db, current_user.family_id))


@router.put("/preference", response_model=StatementPreferenceResponse)
def update_statement_preference(
    payload: StatementPreferenceUpdate,
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Opt in against the current agreement, or revoke.

    Revoking stops future collection; it does not roll back transactions
    that were already confirmed (those go through the import rollback path).
    """
    preference = get_preference(db, current_user.family_id)
    if preference is None:
        preference = StatementImportPreference(
            family_id=current_user.family_id, enabled=False
        )
        db.add(preference)
        db.flush()

    from apps.backend.app.services.scheduled_task import (
        ensure_statement_import_task,
    )

    now = datetime.now(UTC)
    if payload.enabled:
        if payload.consent_version != CURRENT_CONSENT_VERSION:
            raise AppError(ErrorCode.STATEMENT_CONSENT_VERSION_INVALID)
        preference.enabled = True
        preference.consent_version = payload.consent_version
        preference.consented_at = now
        preference.consented_by = current_user.id
        preference.revoked_at = None
    else:
        preference.enabled = False
        preference.revoked_at = now

    ensure_statement_import_task(
        db, family_id=current_user.family_id, enabled=payload.enabled
    )
    db.commit()
    db.refresh(preference)
    return _preference_response(preference)


def _deviation_direction(
    deviation: str | None,
) -> Literal["above", "below", "exact"] | None:
    if deviation is None:
        return None
    try:
        value = Decimal(deviation)
    except (InvalidOperation, ValueError):
        return None
    if value > 0:
        return "above"
    if value < 0:
        return "below"
    return "exact"


def _isolation_reason(
    review: StatementIsolationReview, diagnostic: dict | None
) -> str:
    """Reason for this review, defaulting legacy rows to a truthful fallback."""
    reason = diagnostic.get("reason") if diagnostic else None
    if reason:
        return str(reason)
    if review.opening_balance is None or review.closing_balance is None:
        return "missing_balance"
    return "unbalanced"


def _isolation_item(review: StatementIsolationReview) -> IsolationReviewItem:
    diagnostic = review.get_diagnostic()
    deviation = diagnostic.get("deviation") if diagnostic else None
    currency = diagnostic.get("currency") if diagnostic else None
    return IsolationReviewItem(
        id=review.id,
        source_filename=review.source_filename,
        file_hash=review.file_hash,
        bank=review.bank,
        statement_date=review.statement_date.isoformat()
        if review.statement_date
        else None,
        opening_balance=coerce_money_str(review.opening_balance),
        closing_balance=coerce_money_str(review.closing_balance),
        computed_balance=coerce_money_str(review.computed_balance),
        deviation=str(deviation) if deviation is not None else None,
        deviation_direction=_deviation_direction(deviation),
        currency=str(currency) if currency is not None else None,
        reason=_isolation_reason(review, diagnostic),
        diagnostic=diagnostic,
        status=review.status,
        created_at=review.created_at.isoformat() if review.created_at else "",
    )


@router.get("/isolation", response_model=list[IsolationReviewItem])
def list_isolation_reviews(
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Statements that failed the balance check, open ones first.

    Only non-identifying balance deltas are exposed; statement rows are
    never stored, so there is nothing else to return.
    """
    reviews = (
        db.query(StatementIsolationReview)
        .filter(StatementIsolationReview.family_id == current_user.family_id)
        .order_by(
            case((StatementIsolationReview.status == "open", 0), else_=1),
            StatementIsolationReview.created_at.desc(),
        )
        .all()
    )
    return [_isolation_item(review) for review in reviews]


@router.post("/isolation/{review_id}/revalidate", response_model=dict)
def revalidate_isolation_review(
    review_id: str,
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Re-collect the isolated statement and stage it if the balance now reconciles."""
    from apps.backend.app.services.statement_import import commit_stage_result

    try:
        review_id_int = int(review_id)
    except ValueError:
        raise AppError(ErrorCode.STATEMENT_ISOLATION_NOT_FOUND) from None
    review = (
        db.query(StatementIsolationReview)
        .filter(
            StatementIsolationReview.id == review_id_int,
            StatementIsolationReview.family_id == current_user.family_id,
            StatementIsolationReview.status == "open",
        )
        .first()
    )
    if review is None:
        raise AppError(ErrorCode.STATEMENT_ISOLATION_NOT_FOUND)

    result = revalidate_isolation_draft(
        db, current_user.family_id, current_user.id, review
    )
    if result.get("revalidated"):
        commit_stage_result(db, result)
        review.status = "dismissed"
        db.commit()
    return result


@router.patch("/isolation/{review_id}", response_model=IsolationReviewItem)
def dismiss_isolation_review(
    review_id: str,
    payload: IsolationReviewUpdate,
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Close an open isolation review so it stops being pinned for review.

    Dismissal never creates a pending draft, never touches other reviews or
    drafts, and cannot be reopened; the statement body was never retained, so
    re-validation requires a fresh collection.
    """
    try:
        parsed_id = int(review_id)
    except ValueError:
        raise AppError(ErrorCode.STATEMENT_ISOLATION_NOT_FOUND) from None
    review = (
        db.query(StatementIsolationReview)
        .filter(
            StatementIsolationReview.id == parsed_id,
            StatementIsolationReview.family_id == current_user.family_id,
        )
        .first()
    )
    if review is None:
        raise AppError(ErrorCode.STATEMENT_ISOLATION_NOT_FOUND)
    if review.status != "open":
        raise AppError(ErrorCode.STATEMENT_ISOLATION_ALREADY_CLOSED)
    updated = (
        db.query(StatementIsolationReview)
        .filter(
            StatementIsolationReview.id == review.id,
            StatementIsolationReview.family_id == current_user.family_id,
            StatementIsolationReview.status == "open",
        )
        .update(
            {StatementIsolationReview.status: payload.status},
            synchronize_session=False,
        )
    )
    if updated == 0:
        db.rollback()
        raise AppError(ErrorCode.STATEMENT_ISOLATION_ALREADY_CLOSED)
    db.commit()
    db.refresh(review)
    return _isolation_item(review)


@router.get("/drafts/pending", response_model=ImportPreview)
def get_pending_draft_preview(
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Return the family's most recent pending statement draft for review."""
    draft = (
        db.query(DraftImport)
        .filter(
            DraftImport.family_id == current_user.family_id,
            DraftImport.status == "pending",
            DraftImport.source_format == "statement",
        )
        .order_by(DraftImport.created_at.desc(), DraftImport.id.desc())
        .first()
    )
    if draft is None:
        return ImportPreview(source="statement", report_date=None, items=[])
    items = [
        ImportPreviewItem.model_validate(item)
        for item in draft.get_parsed_items()
        if isinstance(item, dict)
    ]
    return ImportPreview(
        source=draft.source_format,
        report_date=None,
        items=items,
        message=None,
        draft_id=str(draft.id),
    )


@router.get("/drafts/{draft_id}", response_model=ImportPreview)
def get_draft_preview(
    draft_id: str,
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """Read a staged draft back as a preview.

    A scheduler-produced draft has no upload request behind it, so the
    existing preview UI needs a way to load its candidates before the user
    can confirm them.
    """
    try:
        draft_id_int = int(draft_id)
    except ValueError:
        raise AppError(ErrorCode.IMPORT_DRAFT_NOT_FOUND) from None

    draft = (
        db.query(DraftImport)
        .filter(
            DraftImport.id == draft_id_int,
            DraftImport.family_id == current_user.family_id,
        )
        .first()
    )
    if not draft:
        raise AppError(ErrorCode.IMPORT_DRAFT_NOT_FOUND)

    items = [
        ImportPreviewItem.model_validate(item)
        for item in draft.get_parsed_items()
        if isinstance(item, dict)
    ]
    return ImportPreview(
        source=draft.source_format,
        report_date=None,
        items=items,
        message=None,
        draft_id=str(draft.id),
    )


@router.post("/rollback/{draft_id}")
def rollback_import(
    draft_id: str,
    current_user: User = Depends(require_adult),
    db: Session = Depends(get_db),
):
    """R22/R24: rollback a committed import within 30 days.

    Sets is_archived=True on all imported records.
    Checks for cross-references before rollback.
    """
    try:
        draft_id_int = int(draft_id)
    except ValueError:
        raise AppError(ErrorCode.IMPORT_DRAFT_NOT_FOUND) from None
    draft = db.query(DraftImport).filter(DraftImport.id == draft_id_int).first()
    if not draft:
        raise AppError(ErrorCode.IMPORT_DRAFT_NOT_FOUND)

    # Verify ownership.
    if draft.family_id != current_user.family_id:
        raise AppError(ErrorCode.IMPORT_DRAFT_NOT_FOUND)

    # Verify status.
    if draft.status != "committed":
        raise AppError(ErrorCode.IMPORT_ROLLBACK_EXPIRED)

    # Verify within 30-day window (R24).
    now = datetime.now(UTC)
    cutoff = now - timedelta(days=_ROLLBACK_WINDOW_DAYS)
    if draft.created_at is None or draft.created_at.replace(tzinfo=UTC) <= cutoff:
        raise AppError(ErrorCode.IMPORT_ROLLBACK_EXPIRED)

    # Get committed record IDs.
    record_ids = draft.get_committed_record_ids()
    if not record_ids:
        raise AppError(ErrorCode.IMPORT_DRAFT_NOT_FOUND)

    # Check for cross-references (R22): linked_asset_id on liabilities.
    for rid in record_ids:
        # Check if this asset is referenced by any liability.
        linked = (
            db.query(Liability)
            .filter(
                Liability.linked_asset_id == rid,
                Liability.is_archived.is_(False),
            )
            .first()
        )
        if linked:
            raise AppError(ErrorCode.IMPORT_ROLLBACK_REFERENCED)

    # Soft-delete all committed records.
    archived_count = 0
    for rid in record_ids:
        # Try Asset first.
        asset = db.query(Asset).filter_by(id=rid).first()
        if asset and asset.family_id == current_user.family_id:
            asset.is_archived = True
            archived_count += 1
            continue
        # Try Liability.
        liability = db.query(Liability).filter_by(id=rid).first()
        if liability and liability.family_id == current_user.family_id:
            liability.is_archived = True
            archived_count += 1
            continue
        # Statement transactions are hard-deleted: a soft-deleted row would
        # keep occupying UNIQUE(family_id, fingerprint) and block re-import
        # of the corrected version.
        statement = (
            db.query(StatementTransaction)
            .filter_by(id=rid, family_id=current_user.family_id)
            .first()
        )
        if statement:
            db.delete(statement)
            archived_count += 1

    # Statement drafts are linked to a zero-disk hash ledger row; a rollback
    # must release that hash so the same statement can be re-collected.
    if draft.source_format == "statement" and draft.file_hash:
        db.query(StatementHashLedger).filter(
            StatementHashLedger.family_id == current_user.family_id,
            StatementHashLedger.file_hash_sha256 == draft.file_hash,
        ).delete(synchronize_session=False)

    # Update draft status.
    draft.status = "rolled_back"
    draft.rolled_back_at = now
    db.commit()

    return {
        "status": "rolled_back",
        "archived_count": archived_count,
        "draft_id": draft_id,
    }
