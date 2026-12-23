"""Generate the synthetic bank statement fixtures used by the golden tests.

Every fixture here is invented. No real statement, account number, or
customer detail is used, and the script never contacts a mailbox.

Run from ``server/``::

    uv run python scripts/build_bank_statement_fixtures.py

Re-running is idempotent: the same declarations produce byte-identical files.
"""

from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from datetime import UTC, datetime
from pathlib import Path

import openpyxl
import pymupdf

FIXTURE_DIR = (
    Path(__file__).parent.parent / "tests" / "backend" / "fixtures" / "bank_statements"
)

# A fixed timestamp keeps regenerated fixtures byte-identical, so a rebuild
# never shows up as a spurious diff.
FIXED_TIMESTAMP = datetime(2026, 1, 1, tzinfo=UTC)
FIXED_ZIP_DATE = (1980, 1, 1, 0, 0, 0)

SAMPLE_ROWS = [
    ["Transaction Date", "Amount", "Description"],
    ["2026-01-02", "-12.50", "Coffee Shop"],
    ["2026-01-05", "3,250.00", "Salary"],
    ["2026-01-09", "-89.99", "Book Store"],
]

ZIP_ROWS = [
    ["Date", "Amount", "Payee"],
    ["02/01/2026", "-42.10", "Grocer"],
    ["15/01/2026", "1,000.00", "Refund"],
]

XLSX_ROWS = [
    ["Posting Date", "Value", "Details"],
    ["2026/01/03", "-7,25", "Bakery"],
    ["2026/01/11", "120,00", "Transfer In"],
]

TWIN_ROWS = [
    ["Date", "Amount", "Narrative"],
    ["2026-02-01", "-15.00", "Twin A Purchase"],
    ["2026-02-04", "500.00", "Twin A Refund"],
]


def _write_csv(path: Path, rows: list[list[str]]) -> None:
    buffer = io.StringIO()
    csv.writer(buffer, lineterminator="\n").writerows(rows)
    path.write_text(buffer.getvalue(), encoding="utf-8")


def _write_xlsx(path: Path, rows: list[list[str]]) -> None:
    workbook = openpyxl.Workbook()
    workbook.properties.created = FIXED_TIMESTAMP
    workbook.properties.modified = FIXED_TIMESTAMP
    sheet = workbook.active
    for row in rows:
        sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)

    # openpyxl stamps every zip entry with the current time, so a rebuild would
    # differ on the clock alone. Rewrite the entries with a fixed timestamp.
    source = zipfile.ZipFile(io.BytesIO(buffer.getvalue()))
    fixed_stamp = FIXED_TIMESTAMP.strftime("%Y-%m-%dT%H:%M:%SZ")
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            content = source.read(info)
            if info.filename == "docProps/core.xml":
                # openpyxl overwrites the modified time with the save clock.
                content = re.sub(
                    r"(<dcterms:modified[^>]*>)[^<]*<",
                    lambda m: m.group(1) + fixed_stamp + "<",
                    content.decode(),
                ).encode()
            fixed = zipfile.ZipInfo(info.filename, date_time=FIXED_ZIP_DATE)
            fixed.compress_type = zipfile.ZIP_DEFLATED
            target.writestr(fixed, content)


def _write_pdf(path: Path, rows: list[list[str]]) -> None:
    """Render ``rows`` as a ruled table so a table extractor can read it back."""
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

    document.set_metadata(
        {
            "creationDate": "D:20260101000000Z",
            "modDate": "D:20260101000000Z",
            "producer": "numina-fixture",
            "creator": "numina-fixture",
        }
    )
    document.save(path, no_new_id=True)
    document.close()


def _write_zip(path: Path, rows: list[list[str]]) -> None:
    csv_bytes = io.StringIO()
    csv.writer(csv_bytes, lineterminator="\n").writerows(rows)
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        info = zipfile.ZipInfo("statement.csv", date_time=FIXED_ZIP_DATE)
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, csv_bytes.getvalue())


def build() -> None:
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)

    _write_csv(FIXTURE_DIR / "sample_bank.csv", SAMPLE_ROWS)
    _write_pdf(FIXTURE_DIR / "sample_bank.pdf", SAMPLE_ROWS)
    _write_xlsx(FIXTURE_DIR / "sample_xlsx_bank.xlsx", XLSX_ROWS)
    _write_zip(FIXTURE_DIR / "sample_zip_bank.zip", ZIP_ROWS)
    _write_pdf(FIXTURE_DIR / "sample_pdf_twin_a.pdf", TWIN_ROWS)
    _write_pdf(FIXTURE_DIR / "sample_pdf_twin_b.pdf", TWIN_ROWS)

    golden = {
        "sample_bank.csv": {
            "bank_id": "sample_bank",
            "transactions": [
                {
                    "date": "2026-01-02",
                    "amount": "-12.50",
                    "counterparty": "Coffee Shop",
                },
                {"date": "2026-01-05", "amount": "3250.00", "counterparty": "Salary"},
                {
                    "date": "2026-01-09",
                    "amount": "-89.99",
                    "counterparty": "Book Store",
                },
            ],
        },
        "sample_bank.pdf": {
            "bank_id": "sample_bank",
            "transactions": [
                {
                    "date": "2026-01-02",
                    "amount": "-12.50",
                    "counterparty": "Coffee Shop",
                },
                {"date": "2026-01-05", "amount": "3250.00", "counterparty": "Salary"},
                {
                    "date": "2026-01-09",
                    "amount": "-89.99",
                    "counterparty": "Book Store",
                },
            ],
        },
        "sample_xlsx_bank.xlsx": {
            "bank_id": "sample_xlsx_bank",
            "transactions": [
                {"date": "2026-01-03", "amount": "-7.25", "counterparty": "Bakery"},
                {
                    "date": "2026-01-11",
                    "amount": "120.00",
                    "counterparty": "Transfer In",
                },
            ],
        },
        "sample_zip_bank.zip": {
            "bank_id": "sample_zip_bank",
            "transactions": [
                {"date": "2026-01-02", "amount": "-42.10", "counterparty": "Grocer"},
                {"date": "2026-01-15", "amount": "1000.00", "counterparty": "Refund"},
            ],
        },
        "sample_pdf_twin_a.pdf": {
            "bank_id": "sample_pdf_twin_a",
            "transactions": [
                {
                    "date": "2026-02-01",
                    "amount": "-15.00",
                    "counterparty": "Twin A Purchase",
                },
                {
                    "date": "2026-02-04",
                    "amount": "500.00",
                    "counterparty": "Twin A Refund",
                },
            ],
        },
        "sample_pdf_twin_b.pdf": {
            "bank_id": "sample_pdf_twin_b",
            "transactions": [
                {
                    "date": "2026-02-01",
                    "amount": "-15.00",
                    "counterparty": "Twin A Purchase",
                },
                {
                    "date": "2026-02-04",
                    "amount": "500.00",
                    "counterparty": "Twin A Refund",
                },
            ],
        },
    }
    (FIXTURE_DIR / "expected.json").write_text(
        json.dumps(golden, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    build()
    print(f"fixtures written to {FIXTURE_DIR}")
