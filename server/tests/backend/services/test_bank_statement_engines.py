"""Encrypted PDF password and OCR engine execution tests."""

from __future__ import annotations

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterExecutionError
from apps.backend.app.services.bank_statement.extractors import (
    rows_from_pdf,
    rows_from_pdf_vision,
)
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import (
    interpret,
    set_ocr_engine,
)
from apps.backend.app.services.bank_statement.password_resolver import (
    StaticPasswordResolver,
)
from apps.backend.app.services.declarative_config_crypto import (
    EncryptedConfigPasswordResolver,
)
from packages.core.settings import settings
from packages.storage.config_crypto import encrypt_config
from tests.backend.services.bank_statement_conftest import CSV_BYTES, make_config

OPEN_GATE = PrivacyGate.enable(consent_granted=True)


def _encrypted_pdf(password: str) -> bytes:
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.draw_line(pymupdf.Point(40, 40), pymupdf.Point(400, 40))
    page.draw_line(pymupdf.Point(40, 70), pymupdf.Point(400, 70))
    page.draw_line(pymupdf.Point(40, 100), pymupdf.Point(400, 100))
    for x in (40, 200, 300, 400):
        page.draw_line(pymupdf.Point(x, 40), pymupdf.Point(x, 100))
    for y, cells in ((40, ["Transaction Date", "Amount", "Description"]), (70, ["2026-01-02", "-1.00", "A"])):
        for x, text in zip((44, 204, 304), cells, strict=True):
            page.insert_text(pymupdf.Point(x, y + 18), text, fontsize=9)
    data = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw=password, user_pw=password)
    doc.close()
    return data


def test_rows_from_pdf_decrypts_with_resolved_password():
    pdf = _encrypted_pdf("bank-secret-42")
    with pytest.raises(AdapterExecutionError):
        rows_from_pdf(pdf)
    assert rows_from_pdf(pdf, password="bank-secret-42") == [["Transaction Date", "Amount", "Description"], ["2026-01-02", "-1.00", "A"]]  # noqa: S106


def test_encrypted_config_password_resolver(monkeypatch):
    encrypted = encrypt_config({"cmb_2026": "bank-secret-42"})
    monkeypatch.setattr(settings, "STATEMENT_PDF_PASSWORDS", encrypted)
    resolver = EncryptedConfigPasswordResolver()

    assert resolver.resolve("config_crypto", "cmb_2026") == "bank-secret-42"
    assert resolver.resolve("config_crypto", "missing") is None
    assert resolver.resolve("other_store", "cmb_2026") is None


def test_interpreter_uses_password_resolver_without_echoing_secret():
    pdf = _encrypted_pdf("bank-secret-42")
    config = make_config(
        password_reference={"store": "config_crypto", "key": "cmb_2026"}
    )
    resolver = StaticPasswordResolver({("config_crypto", "cmb_2026"): "bank-secret-42"})

    statement = interpret(pdf, config, gate=OPEN_GATE, password_resolver=resolver)
    assert len(statement.transactions) == 1
    assert statement.transactions[0].counterparty == "A"
    assert "bank-secret-42" not in repr(statement)
    assert "bank-secret-42" not in repr(config)

    with pytest.raises(AdapterExecutionError) as exc_info:
        interpret(pdf, config, gate=OPEN_GATE, password_resolver=StaticPasswordResolver({}))
    assert "bank-secret-42" not in str(exc_info.value)


def test_ocr_engine_executes_declaration():
    config = make_config(ocr={"enabled": True})
    with pytest.raises(AdapterExecutionError, match="no OCR engine"):
        interpret(CSV_BYTES, config, gate=OPEN_GATE)

    set_ocr_engine(lambda _data: [["2026-01-02", "-1.00", "A"]])
    try:
        statement = interpret(CSV_BYTES, config, gate=OPEN_GATE)
        assert len(statement.transactions) == 1
        assert statement.transactions[0].counterparty == "A"
    finally:
        set_ocr_engine(None)


def test_rows_from_pdf_vision_requires_engine():
    with pytest.raises(AdapterExecutionError, match="no OCR engine"):
        rows_from_pdf_vision(b"fake")
    assert rows_from_pdf_vision(b"fake", lambda _: [["2026-01-02", "-1.00", "A"]])
