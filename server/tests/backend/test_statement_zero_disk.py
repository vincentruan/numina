"""Zero-disk statement pipeline: in-memory only, destroy in finally, dedup."""

from __future__ import annotations

import ast
import hashlib
from pathlib import Path

import pytest

from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.statement_fixtures import (
    GOLDEN_ATTACHMENT_MIME,
    GOLDEN_ATTACHMENT_UID,
    GOLDEN_ATTACHMENT_UIDVALIDITY,
    golden_attachment_bytes,
)
from apps.backend.app.services.statement_zero_disk import (
    Attachment,
    AttachmentValidationError,
    LedgerEntry,
    StatementData,
    process_attachment,
    record_ledger_entry,
    validate_attachment,
)
from packages.db.models.statement_hash_ledger import StatementHashLedger

FAMILY_ID = 9_000_001
OPEN_GATE = PrivacyGate.enable(consent_granted=True)
CONSENT_VERSION = "v1"
ZERO_DISK_MODULE = (
    Path(__file__).resolve().parents[2]
    / "apps"
    / "backend"
    / "app"
    / "services"
    / "statement_zero_disk.py"
)


def _attachment(data: bytes | None = None, **overrides) -> Attachment:
    raw = golden_attachment_bytes() if data is None else data
    values = {
        "filename": "cmb-credit-card-2026-11.pdf",
        "content": bytearray(raw),
        "mime": GOLDEN_ATTACHMENT_MIME,
        "uidvalidity": GOLDEN_ATTACHMENT_UIDVALIDITY,
        "uid": GOLDEN_ATTACHMENT_UID,
    }
    values.update(overrides)
    return Attachment(**values)


def _stage_spy(calls: list[StatementData]):
    def _stage(data: StatementData) -> dict:
        calls.append(data)
        return {"staged": True, "reason": "balanced", "draft_id": "1"}

    return _stage


def _ledger_rows(db, family_id=FAMILY_ID):
    return (
        db.query(StatementHashLedger)
        .filter(StatementHashLedger.family_id == family_id)
        .all()
    )


def _files_under(root: Path) -> set[Path]:
    if not root.exists():
        return set()
    return {p for p in root.rglob("*") if p.is_file()}


class TestAttachmentValidation:
    def test_accepts_synthetic_csv(self):
        assert validate_attachment(_attachment()) is not None

    def test_rejects_empty_bytes(self):
        with pytest.raises(AttachmentValidationError):
            validate_attachment(_attachment(b""))

    def test_rejects_unknown_magic(self):
        with pytest.raises(AttachmentValidationError):
            validate_attachment(_attachment(b"not a statement at all"))

    def test_rejects_mime_contradicting_bytes(self):
        with pytest.raises(AttachmentValidationError):
            validate_attachment(_attachment(mime="application/pdf"))

    def test_accepts_mime_with_charset_parameter(self):
        assert (
            validate_attachment(_attachment(mime="text/csv; charset=utf-8")) is not None
        )

    def test_rejects_overlong_filename(self):
        with pytest.raises(AttachmentValidationError):
            validate_attachment(_attachment(filename="a" * 501))

    def test_rejects_control_characters_in_filename(self):
        with pytest.raises(AttachmentValidationError):
            validate_attachment(_attachment(filename="statement\nforged"))


class TestProcessAttachment:
    def test_parses_in_memory_and_destroys_buffer(self, db):
        attachment = _attachment()
        calls: list[StatementData] = []

        outcome = process_attachment(
            db,
            family_id=FAMILY_ID,
            consent_version=CONSENT_VERSION,
            attachment=attachment,
            gate=OPEN_GATE,
            stage=_stage_spy(calls),
            opening_balance="0.00",
            closing_balance="-128.40",
            bank="招商银行",
        )

        assert outcome.duplicate is False
        assert len(calls) == 1
        assert [str(tx["amount"]) for tx in calls[0].transactions] == [
            "-58.40",
            "-70.00",
        ]
        assert (
            calls[0].file_hash == hashlib.sha256(golden_attachment_bytes()).hexdigest()
        )
        # R7: the in-memory buffer is cleared on the success path.
        assert len(attachment.content) == 0
        assert outcome.ledger_entry is not None
        assert outcome.ledger_entry.source_filename == attachment.filename
        assert outcome.ledger_entry.file_hash_sha256 == calls[0].file_hash
        assert outcome.ledger_entry.mime == GOLDEN_ATTACHMENT_MIME
        assert outcome.ledger_entry.imap_uidvalidity == GOLDEN_ATTACHMENT_UIDVALIDITY
        assert outcome.ledger_entry.imap_uid == GOLDEN_ATTACHMENT_UID
        assert outcome.ledger_entry.consent_version == CONSENT_VERSION

    def test_no_file_created_under_tmp_or_data_root(self, db, tmp_path, monkeypatch):
        from apps.backend.app.config import settings as backend_settings

        monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
        before = _files_under(tmp_path)

        attachment = _attachment()
        process_attachment(
            db,
            family_id=FAMILY_ID,
            consent_version=CONSENT_VERSION,
            attachment=attachment,
            gate=OPEN_GATE,
            stage=_stage_spy([]),
            opening_balance="0.00",
            closing_balance="-128.40",
        )

        assert _files_under(tmp_path) == before
        assert len(attachment.content) == 0

    def test_second_identical_file_is_deduped(self, db):
        calls: list[StatementData] = []
        first = process_attachment(
            db,
            family_id=FAMILY_ID,
            consent_version=CONSENT_VERSION,
            attachment=_attachment(),
            gate=OPEN_GATE,
            stage=_stage_spy(calls),
            opening_balance="0.00",
            closing_balance="-128.40",
        )
        second_attachment = _attachment()
        second = process_attachment(
            db,
            family_id=FAMILY_ID,
            consent_version=CONSENT_VERSION,
            attachment=second_attachment,
            gate=OPEN_GATE,
            stage=_stage_spy(calls),
            opening_balance="0.00",
            closing_balance="-128.40",
        )

        assert first.duplicate is False
        assert second.duplicate is True
        # Second occurrence is not parsed or staged again.
        assert len(calls) == 1
        assert len(second_attachment.content) == 0

    def test_dedup_is_per_family(self, db):
        calls: list[StatementData] = []
        process_attachment(
            db,
            family_id=FAMILY_ID,
            consent_version=CONSENT_VERSION,
            attachment=_attachment(),
            gate=OPEN_GATE,
            stage=_stage_spy(calls),
            opening_balance="0.00",
            closing_balance="-128.40",
        )
        other_family = process_attachment(
            db,
            family_id=FAMILY_ID + 1,
            consent_version=CONSENT_VERSION,
            attachment=_attachment(),
            gate=OPEN_GATE,
            stage=_stage_spy(calls),
            opening_balance="0.00",
            closing_balance="-128.40",
        )

        assert other_family.duplicate is False
        assert len(calls) == 2

    def test_parse_failure_clears_buffer_and_records_nothing(self, db):
        attachment = _attachment(
            data=b"%PDF-1.4 this is not a parseable statement table" + b"x" * 64,
            mime="application/pdf",
        )

        from apps.backend.app.services.bank_statement.errors import (
            AdapterExecutionError,
            AdapterRoutingError,
        )

        with pytest.raises((AdapterExecutionError, AdapterRoutingError)):
            process_attachment(
                db,
                family_id=FAMILY_ID,
                consent_version=CONSENT_VERSION,
                attachment=attachment,
                gate=OPEN_GATE,
                stage=_stage_spy([]),
                opening_balance="0.00",
                closing_balance="-128.40",
            )

        # R7/AE3: buffer cleared, nothing persisted.
        assert len(attachment.content) == 0
        assert _ledger_rows(db) == []

    def test_validation_failure_clears_buffer(self, db):
        attachment = _attachment(data=b"zzzzzzzzzzzzzzzzzzzz")

        with pytest.raises(AttachmentValidationError):
            process_attachment(
                db,
                family_id=FAMILY_ID,
                consent_version=CONSENT_VERSION,
                attachment=attachment,
                gate=OPEN_GATE,
                stage=_stage_spy([]),
            )

        assert len(attachment.content) == 0
        assert _ledger_rows(db) == []


class TestLedger:
    def test_unique_constraint_is_per_family_sha(self, db):
        entry = LedgerEntry(
            family_id=FAMILY_ID,
            source_filename="a.pdf",
            file_hash_sha256="a" * 64,
            mime="text/csv",
            imap_uidvalidity=1,
            imap_uid=10,
            consent_version="v1",
        )
        assert record_ledger_entry(db, entry) is True
        assert record_ledger_entry(db, entry) is False
        rows = _ledger_rows(db)
        assert len(rows) == 1
        assert rows[0].created_at is not None

    def test_ledger_has_no_content_columns(self):
        columns = set(StatementHashLedger.__table__.columns.keys())
        assert columns == {
            "id",
            "family_id",
            "source_filename",
            "file_hash_sha256",
            "mime",
            "imap_uidvalidity",
            "imap_uid",
            "consent_version",
            "created_at",
        }

    def test_unique_constraint_in_metadata(self):
        names = {
            constraint.name
            for constraint in StatementHashLedger.__table__.constraints
            if constraint.name
        }
        assert "uq_statement_hash_ledger_family_sha" in names


class TestNoDiskByConstruction:
    def test_pipeline_module_has_no_disk_write_calls(self):
        tree = ast.parse(ZERO_DISK_MODULE.read_text(encoding="utf-8"))
        banned_attrs = {
            "write_bytes",
            "write_text",
            "mkdir",
            "makedirs",
            "save",
            "copy",
            "copyfile",
            "unlink",
            "rmtree",
            "tempfile",
        }
        banned_imports = {"tempfile", "shutil", "pathlib"}
        offenders: list[str] = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Attribute) and node.attr in banned_attrs:
                offenders.append(node.attr)
            if isinstance(node, ast.Import):
                for alias in node.names:
                    if alias.name.split(".")[0] in banned_imports:
                        offenders.append(alias.name)
            if (
                isinstance(node, ast.ImportFrom)
                and node.module
                and node.module.split(".")[0] in banned_imports
            ):
                offenders.append(node.module)
            if isinstance(node, ast.Call):
                func = node.func
                if isinstance(func, ast.Name) and func.id == "open":
                    offenders.append("open")
                if isinstance(func, ast.Attribute) and func.attr == "open":
                    owner = func.value
                    # pymupdf/pdfplumber open() read in-memory PDF bytes only.
                    if not (
                        isinstance(owner, ast.Name)
                        and owner.id in {"pymupdf", "pdfplumber"}
                    ):
                        offenders.append("open")
        assert offenders == []


class TestPrivacyContract:
    def test_cost_tags_are_verbatim(self):
        from apps.backend.app.constants.statement_tags import COST_TAGS

        assert COST_TAGS == (
            "生存成本：体面活着的底线",
            "投资成本：未来能变现的种子",
            "浪费成本：为情绪买单",
        )

    def test_minimal_model_payload_excludes_forbidden_fields(self):
        from datetime import date
        from decimal import Decimal

        from apps.backend.app.services.bank_statement.interpreter import (
            ParsedTransaction,
        )
        from apps.backend.app.services.bank_statement.model_payload import (
            to_model_payload,
        )
        from packages.domain.consent.service import build_minimal_classification_payload

        payload = to_model_payload(
            [
                ParsedTransaction(
                    date=date(2026, 11, 3),
                    amount=Decimal("-58.40"),
                    counterparty="星巴克咖啡",
                )
            ],
            context={"currency": "CNY", "filename": "secret.pdf"},
        )
        assert payload == {
            "currency": "CNY",
            "transactions": [
                {
                    "date": "2026-11-03",
                    "amount": "-58.40",
                    "counterparty": "星巴克咖啡",
                }
            ],
        }
        from packages.domain.consent.service import ConsentScopeError

        forbidden = {"filename", "attachment_bytes", "body", "sender"}
        for key in forbidden:
            with pytest.raises(ConsentScopeError):
                build_minimal_classification_payload(**{key: "x"})
        minimal = build_minimal_classification_payload(
            amount="-58.40", currency="CNY", merchant="星巴克咖啡"
        )
        assert set(minimal) <= {
            "sha256_hash",
            "amount",
            "currency",
            "merchant",
            "transaction_date",
            "category_hint",
        }
        assert "sha256_hash" not in minimal


class TestScannedPdfHook:
    def test_image_pdf_uses_in_memory_pages_and_clears_them(
        self, db, tmp_path, monkeypatch
    ):
        import pymupdf

        from apps.backend.app.config import settings as backend_settings
        from apps.backend.app.services.statement_zero_disk import (
            is_image_based_pdf,
            process_attachment,
        )

        monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
        doc = pymupdf.open()
        page = doc.new_page()
        # Draw an image-like page: raster content with no extractable text.
        pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 40), False)
        pix.clear_with(200)
        page.insert_image(pymupdf.Rect(40, 40, 300, 200), pixmap=pix)
        pdf_bytes = doc.tobytes()
        doc.close()
        assert is_image_based_pdf(pdf_bytes) is True

        captured: dict = {}

        def _handler(pages):
            captured["pages"] = pages
            captured["lengths"] = [len(p) for p in pages]
            return StatementData(
                source_filename="scanned.pdf",
                file_hash="a" * 64,
                bank="sample",
                opening_balance="0.00",
                closing_balance="0.00",
                transactions=(),
            )

        attachment = _attachment(
            data=pdf_bytes,
            filename="scanned.pdf",
            mime="application/pdf",
        )
        outcome = process_attachment(
            db,
            family_id=FAMILY_ID,
            consent_version=CONSENT_VERSION,
            attachment=attachment,
            gate=OPEN_GATE,
            stage=_stage_spy([]),
            scanned_pdf_handler=_handler,
        )

        assert outcome.duplicate is False
        assert len(captured["lengths"]) >= 1
        assert all(length > 0 for length in captured["lengths"])
        # Page buffers are cleared in finally after the handler returns.
        assert all(len(p) == 0 for p in captured["pages"])
        assert len(attachment.content) == 0
        assert not any(p.is_file() for p in tmp_path.rglob("*"))

    def test_scanned_pdf_without_handler_is_rejected(self, db):
        import pymupdf

        from apps.backend.app.services.statement_zero_disk import process_attachment

        doc = pymupdf.open()
        page = doc.new_page()
        pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 40), False)
        pix.clear_with(200)
        page.insert_image(pymupdf.Rect(40, 40, 300, 200), pixmap=pix)
        pdf_bytes = doc.tobytes()
        doc.close()

        attachment = _attachment(data=pdf_bytes, mime="application/pdf")
        from apps.backend.app.services.bank_statement.errors import AdapterRoutingError

        with pytest.raises(AdapterRoutingError):
            process_attachment(
                db,
                family_id=FAMILY_ID,
                consent_version=CONSENT_VERSION,
                attachment=attachment,
                gate=OPEN_GATE,
                stage=_stage_spy([]),
            )
        assert len(attachment.content) == 0


def test_attachment_repr_does_not_expose_bytes():
    secret = b"SECRET-STATEMENT-BYTES"
    attachment = _attachment(data=secret)

    assert "SECRET-STATEMENT-BYTES" not in repr(attachment)
