"""Content extractors: turn statement bytes into raw rows.

Each extractor is format-specific but bank-agnostic. Which extractor runs is
decided by the declaration's ``content_formats``, so a new bank reuses these
without new code.
"""

from __future__ import annotations

import csv
import io
import zipfile
from decimal import Decimal, InvalidOperation

import openpyxl
import pdfplumber

from .errors import AdapterExecutionError
from .registry import NumberFormat

# Ceilings for untrusted archive input. A statement archive is a few MB at
# most; anything beyond these bounds is either corrupt or hostile.
MAX_ENTRIES = 32
MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
MAX_ZIP_NESTING = 4


def rows_from_csv(data: bytes) -> list[list[str]]:
    """Read a CSV statement into rows of strings."""
    text = data.decode("utf-8-sig", errors="replace")
    return [[cell.strip() for cell in row] for row in csv.reader(io.StringIO(text))]


def rows_from_xlsx(data: bytes) -> list[list[str]]:
    """Read the first worksheet of an XLSX workbook into rows of strings."""
    workbook = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        sheet = workbook.active
        if sheet is None:
            return []
        rows: list[list[str]] = []
        for raw_row in sheet.iter_rows(values_only=True):
            rows.append(["" if cell is None else str(cell).strip() for cell in raw_row])
        return rows
    finally:
        workbook.close()


def rows_from_pdf(data: bytes) -> list[list[str]]:
    """Read the first table found in a text-based PDF into rows of strings.

    A PDF with no extractable table is a scanned image, which the declared
    pipeline cannot parse without an OCR engine.
    """
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables() or []:
                if table:
                    return [
                        ["" if cell is None else str(cell).strip() for cell in row]
                        for row in table
                    ]
    raise AdapterExecutionError(
        "no extractable table in PDF (scanned statement requires an OCR engine)"
    )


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
    if depth > allowed_nesting:
        raise AdapterExecutionError(
            f"zip nested deeper than declared zip_nesting={allowed_nesting}"
        )

    payloads: list[bytes] = []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = [info for info in archive.infolist() if not info.is_dir()]
        if len(members) > MAX_ENTRIES:
            raise AdapterExecutionError(
                f"zip contains {len(members)} entries, above the limit of {MAX_ENTRIES}"
            )
        for info in members:
            budget.charge(info.file_size)
            payload = archive.read(info)
            if payload.startswith(b"PK\x03\x04"):
                payloads.extend(unpack_zip(payload, depth + 1, allowed_nesting, budget))
            else:
                payloads.append(payload)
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
