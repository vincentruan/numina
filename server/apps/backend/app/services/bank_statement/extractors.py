"""Content extractors: turn statement bytes into raw rows.

Each extractor is format-specific but bank-agnostic. Which extractor runs is
decided by the declaration's ``content_formats``, so a new bank reuses these
without new code.
"""

from __future__ import annotations

import csv
import io
import zipfile
from collections.abc import Callable
from decimal import Decimal, InvalidOperation

import openpyxl
import pdfplumber

from .errors import AdapterExecutionError
from .registry import NumberFormat
from .taxonomy import ZIP_MAGIC

# Ceilings for untrusted archive input. A statement archive is a few MB at
# most; anything beyond these bounds is either corrupt or hostile.
MAX_INPUT_BYTES = 64 * 1024 * 1024
MAX_ENTRIES = 32
MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
MAX_ZIP_NESTING = 4


def _cell(value: object) -> str:
    """Normalise a spreadsheet or PDF table cell to trimmed text."""
    return "" if value is None else str(value).strip()


def rows_from_csv(data: bytes) -> list[list[str]]:
    """Read a CSV statement into rows of strings."""
    text = data.decode("utf-8-sig", errors="replace")
    return [[cell.strip() for cell in row] for row in csv.reader(io.StringIO(text))]


def rows_from_xlsx(data: bytes) -> list[list[str]]:
    """Read the first worksheet of an XLSX workbook into rows of strings."""
    try:
        workbook = openpyxl.load_workbook(
            io.BytesIO(data), read_only=True, data_only=True
        )
    except Exception as exc:
        raise AdapterExecutionError("workbook is not a readable XLSX file") from exc
    try:
        sheet = workbook.active
        if sheet is None:
            return []
        rows: list[list[str]] = []
        for raw_row in sheet.iter_rows(values_only=True):
            rows.append([_cell(cell) for cell in raw_row])
        return rows
    finally:
        workbook.close()


def rows_from_pdf(data: bytes, password: str | None = None) -> list[list[str]]:
    """Read the first table found in a text-based PDF into rows of strings.

    An encrypted PDF is only opened when ``password`` was resolved from the
    encrypted config store; the secret is never logged or echoed in an error.
    A PDF with no extractable table is a scanned image, which needs OCR.
    """
    try:
        with pdfplumber.open(io.BytesIO(data), password=password) as pdf:
            for page in pdf.pages:
                for table in page.extract_tables() or []:
                    if table:
                        return [[_cell(cell) for cell in row] for row in table]
    except Exception as exc:
        raise AdapterExecutionError(
            "PDF is not a readable text-based document"
        ) from exc
    raise AdapterExecutionError(
        "no extractable table in PDF (scanned statement requires an OCR engine)"
    )


def rows_from_pdf_vision(
    data: bytes, ocr_client: Callable[[bytes], list[list[str]]] | None = None
) -> list[list[str]]:
    """Extract rows from a scanned PDF via the injected OCR/vision engine."""
    if ocr_client is None:
        raise AdapterExecutionError("no OCR engine is available")
    try:
        rows = ocr_client(data)
    except Exception as exc:
        raise AdapterExecutionError("OCR extraction failed") from exc
    if not rows:
        raise AdapterExecutionError("OCR produced no statement rows")
    return [[_cell(cell) for cell in row] for row in rows]


def unpack_zip(
    data: bytes,
    depth: int,
    allowed_nesting: int,
    budget: _ExpansionBudget | None = None,
) -> list[bytes]:
    """Return the leaf payloads inside ``data``, unpacking up to ``allowed_nesting``.

    The expansion budget is shared across every nesting level. A nested archive
    can keep each level small while the whole tree expands far past the limit,
    so counting per level would let a bomb through.

    Raises:
        AdapterExecutionError: the archive exceeds the entry or expansion
            budget, or it is nested more deeply than the declaration allows.
    """
    if budget is None:
        budget = _ExpansionBudget()
    if depth > allowed_nesting or depth > MAX_ZIP_NESTING:
        raise AdapterExecutionError(
            f"zip nested deeper than declared zip_nesting={allowed_nesting}"
        )

    payloads: list[bytes] = []
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = [info for info in archive.infolist() if not info.is_dir()]
            if len(members) > MAX_ENTRIES:
                raise AdapterExecutionError(
                    f"zip contains {len(members)} entries, above the limit of {MAX_ENTRIES}"
                )
            for info in members:
                budget.charge(info.file_size)
                payload = archive.read(info)
                # Zip headers can lie about uncompressed size; charge the real count.
                budget.charge(max(0, len(payload) - info.file_size))
                if payload.startswith(ZIP_MAGIC):
                    payloads.extend(
                        unpack_zip(payload, depth + 1, allowed_nesting, budget)
                    )
                else:
                    payloads.append(payload)
    except zipfile.BadZipFile as exc:
        raise AdapterExecutionError("archive is not a readable zip file") from exc
    return payloads


class _ExpansionBudget:
    """Cumulative uncompressed bytes across every archive level."""

    def __init__(self) -> None:
        self._used = 0

    def charge(self, size: int) -> None:
        if size < 0:
            raise AdapterExecutionError("zip entry declares a negative size")
        self._used += size
        if self._used > MAX_UNCOMPRESSED_BYTES:
            raise AdapterExecutionError(
                f"zip expands past the {MAX_UNCOMPRESSED_BYTES} byte budget"
            )


def parse_amount(raw: str, number_format: NumberFormat) -> Decimal:
    """Parse a declared-format amount into an exact decimal.

    Raises:
        AdapterExecutionError: the cell is not a number in the declared format.
    """
    text = raw.strip().replace(" ", "")
    if not text:
        raise AdapterExecutionError("amount cell is empty")

    for symbol in ("¥", "$", "€", "£", "RMB", "CNY"):
        text = text.replace(symbol, "")

    negative = text.startswith("(") and text.endswith(")")
    if negative:
        text = text[1:-1]
    if text.startswith("-"):
        negative = True
        text = text[1:]
    elif text.startswith("+"):
        text = text[1:]

    thousands = number_format.thousands_separator
    if thousands:
        text = text.replace(thousands, "")
    if number_format.decimal_separator != ".":
        text = text.replace(number_format.decimal_separator, ".")

    try:
        value = Decimal(text)
    except InvalidOperation:
        raise AdapterExecutionError(
            "amount cell is not a number in the declared format"
        ) from None

    return -value if negative else value
