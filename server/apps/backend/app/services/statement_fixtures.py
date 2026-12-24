"""Golden statement fixtures for offline verification.

Wave A/B never connect to a mailbox. These synthetic statements stand in for
a downloaded bank statement so the balance gate, staging, dedup, and the
zero-disk pipeline can be exercised without touching a real inbox.

The attachment bytes are synthetic CSV held in memory: nothing is written to
disk, and the file hash is the real SHA-256 of those bytes.
"""

import hashlib
from datetime import date
from decimal import Decimal

GOLDEN_ATTACHMENT_MIME = "text/csv"
GOLDEN_ATTACHMENT_UIDVALIDITY = 1
GOLDEN_ATTACHMENT_UID = 1001
GOLDEN_ATTACHMENT_FROM = "statements@sample.bank"
GOLDEN_ATTACHMENT_SUBJECT = "Monthly Statement"

_GOLDEN_ATTACHMENT_BYTES = (
    "Transaction Date,Amount,Description\n"
    "2026-11-03,-58.40,星巴克咖啡\n"
    "2026-11-12,-70.00,美团外卖\n"
).encode()

_FILE_HASH = hashlib.sha256(_GOLDEN_ATTACHMENT_BYTES).hexdigest()


def golden_attachment_bytes() -> bytes:
    """Synthetic CSV bytes for the balanced statement attachment."""
    return _GOLDEN_ATTACHMENT_BYTES


def _build_pdf_bytes(rows: list[list[str]]) -> bytes:
    """Render rows as a ruled table PDF in memory (no filesystem write)."""
    import pymupdf

    document = pymupdf.open()
    page = document.new_page()
    column_widths = [110.0, 90.0, 240.0]
    row_height = 20.0
    left, top = 50.0, 70.0
    table_width = sum(column_widths)
    table_height = row_height * len(rows)
    for index in range(len(rows) + 1):
        y = top + index * row_height
        page.draw_line(pymupdf.Point(left, y), pymupdf.Point(left + table_width, y))
    x = left
    for width in [0.0, *column_widths]:
        x += width
        page.draw_line(pymupdf.Point(x, top), pymupdf.Point(x, top + table_height))
    for row_index, row in enumerate(rows):
        x = left
        for column_index, cell in enumerate(row):
            page.insert_text(
                pymupdf.Point(x + 4, top + row_index * row_height + 14),
                str(cell),
                fontsize=10,
            )
            x += column_widths[column_index]
    data = document.tobytes()
    document.close()
    return data


_GOLDEN_PDF_BYTES = _build_pdf_bytes(
    [
        ["Transaction Date", "Amount", "Description"],
        ["2026-11-03", "-58.40", "Starbucks"],
        ["2026-11-12", "-70.00", "Meituan"],
    ]
)


def _build_scanned_pdf_bytes() -> bytes:
    """Render an image-only PDF page (no extractable text) in memory."""
    import pymupdf

    document = pymupdf.open()
    page = document.new_page()
    pixmap = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 40), False)
    pixmap.clear_with(200)
    page.insert_image(pymupdf.Rect(40, 40, 300, 200), pixmap=pixmap)
    data = document.tobytes()
    document.close()
    return data


_GOLDEN_SCANNED_PDF_BYTES = _build_scanned_pdf_bytes()


def golden_pdf_attachment_bytes() -> bytes:
    """Synthetic text-table PDF bytes for the balanced statement attachment."""
    return _GOLDEN_PDF_BYTES


def golden_scanned_pdf_attachment_bytes() -> bytes:
    """Synthetic image-only (scanned) PDF bytes for arm (a) tests."""
    return _GOLDEN_SCANNED_PDF_BYTES


def _transaction(day: int, amount: str, counterparty: str) -> dict:
    return {
        "posting_date": date(2026, 11, day),
        "amount": Decimal(amount),
        "counterparty": counterparty,
        "currency": "CNY",
        "notes": None,
    }


def golden_balanced_statement() -> dict:
    """Opening + sum(amounts) == closing, so the gate passes."""
    return {
        "source_filename": "cmb-credit-card-2026-11.pdf",
        "file_hash": _FILE_HASH,
        "bank": "招商银行",
        "statement_date": date(2026, 11, 30),
        "opening_balance": Decimal("0.00"),
        "closing_balance": Decimal("-128.40"),
        "transactions": [
            _transaction(3, "-58.40", "星巴克咖啡"),
            _transaction(12, "-70.00", "美团外卖"),
        ],
        "attachment_bytes": _GOLDEN_ATTACHMENT_BYTES,
        "attachment_mime": GOLDEN_ATTACHMENT_MIME,
        "attachment_uidvalidity": GOLDEN_ATTACHMENT_UIDVALIDITY,
        "attachment_uid": GOLDEN_ATTACHMENT_UID,
        "attachment_from_header": GOLDEN_ATTACHMENT_FROM,
        "attachment_subject_header": GOLDEN_ATTACHMENT_SUBJECT,
    }


def golden_pdf_statement() -> dict:
    """Balanced statement whose attachment is a real (synthetic) text PDF."""
    statement = golden_balanced_statement()
    statement["source_filename"] = "cmb-credit-card-2026-11.pdf"
    statement["attachment_bytes"] = _GOLDEN_PDF_BYTES
    statement["attachment_mime"] = "application/pdf"
    statement["file_hash"] = hashlib.sha256(_GOLDEN_PDF_BYTES).hexdigest()
    return statement


def golden_scanned_pdf_statement() -> dict:
    """Balanced statement whose attachment is an image-only (scanned) PDF."""
    statement = golden_balanced_statement()
    statement["source_filename"] = "scanned-2026-11.pdf"
    statement["attachment_bytes"] = _GOLDEN_SCANNED_PDF_BYTES
    statement["attachment_mime"] = "application/pdf"
    statement["file_hash"] = hashlib.sha256(_GOLDEN_SCANNED_PDF_BYTES).hexdigest()
    return statement


def golden_unbalanced_statement() -> dict:
    """Same rows, but closing does not reconcile — must go to isolation."""
    statement = golden_balanced_statement()
    statement["source_filename"] = "cmb-credit-card-2026-12.pdf"
    statement["closing_balance"] = Decimal("-100.00")
    return statement
