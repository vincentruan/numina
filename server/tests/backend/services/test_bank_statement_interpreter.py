"""Tests for the generic interpreter."""

import io
import zipfile
from pathlib import Path

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterExecutionError
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.interpreter import interpret
from apps.backend.app.services.bank_statement.registry import BankAdapterConfig

FIXTURES = Path(__file__).parent.parent / "fixtures" / "bank_statements"


OPEN_GATE = PrivacyGate.enable(consent_granted=True)


def _config(**overrides) -> BankAdapterConfig:
    base = {
        "bank_id": "sample_bank",
        "display_name": "Sample Bank",
        "from_pattern": r"^statements@sample\.bank$",
        "subject_pattern": "Statement",
        "column_mapping": {
            "date": "Transaction Date",
            "amount": "Amount",
            "counterparty": "Description",
        },
        "date_format": "%Y-%m-%d",
        "number_format": {"decimal_separator": ".", "thousands_separator": ","},
        "content_formats": ["pdf_table", "csv"],
        "magic_signatures": ["%PDF-", "csv"],
    }
    base.update(overrides)
    return BankAdapterConfig.model_validate(base)


def _csv_bytes(text: str) -> bytes:
    return text.encode("utf-8")


class TestInterpretCsv:
    def test_parses_rows_into_transactions(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n"
            "2026-01-02,-12.50,Coffee Shop\n"
            '2026-01-05,"3,250.00",Salary\n'
        )

        statement = interpret(data, _config(), gate=OPEN_GATE)

        assert statement.row_count == 2
        assert str(statement.transactions[0].amount) == "-12.50"
        assert str(statement.transactions[1].amount) == "3250.00"
        assert statement.transactions[1].counterparty == "Salary"
        assert statement.bank_id == "sample_bank"

    def test_skips_blank_rows(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n,, \n"
        )

        assert interpret(data, _config(), gate=OPEN_GATE).row_count == 1

    def test_result_carries_no_raw_statement_body(self):
        raw_line = "2026-01-02,-1.00,SECRET"
        data = _csv_bytes(f"Transaction Date,Amount,Description\n{raw_line}\n")

        statement = interpret(data, _config(), gate=OPEN_GATE)

        # Normalised values may appear; the raw statement body must not.
        assert raw_line not in repr(statement)
        assert "Transaction Date" not in repr(statement)
        assert not any(
            isinstance(getattr(statement, f), bytes) for f in vars(statement)
        )


class TestInterpretPdf:
    def test_parses_table_from_text_pdf(self):
        statement = interpret(
            (FIXTURES / "sample_bank.pdf").read_bytes(), _config(), gate=OPEN_GATE
        )

        assert statement.row_count == 3
        assert str(statement.transactions[0].amount) == "-12.50"

    def test_raises_when_pdf_has_no_table(self):
        import pymupdf

        document = pymupdf.open()
        page = document.new_page()
        page.insert_text(pymupdf.Point(50, 50), "no table here", fontsize=10)
        buffer = io.BytesIO()
        document.save(buffer)
        document.close()

        with pytest.raises(AdapterExecutionError, match="OCR"):
            interpret(buffer.getvalue(), _config(), gate=OPEN_GATE)


class TestInterpretXlsx:
    def test_parses_workbook(self):
        adapter = _config(
            bank_id="sample_xlsx_bank",
            column_mapping={
                "date": "Posting Date",
                "amount": "Value",
                "counterparty": "Details",
            },
            date_format="%Y/%m/%d",
            number_format={"decimal_separator": ",", "thousands_separator": "."},
            content_formats=["xlsx"],
            magic_signatures=["xlsx"],
        )

        statement = interpret(
            (FIXTURES / "sample_xlsx_bank.xlsx").read_bytes(), adapter, gate=OPEN_GATE
        )

        assert statement.row_count == 2
        assert str(statement.transactions[0].amount) == "-7.25"
        assert str(statement.transactions[1].amount) == "120.00"


class TestInterpretZip:
    def test_unpacks_and_parses_nested_payload(self):
        adapter = _config(
            bank_id="sample_zip_bank",
            column_mapping={
                "date": "Date",
                "amount": "Amount",
                "counterparty": "Payee",
            },
            date_format="%d/%m/%Y",
            zip_nesting=1,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        statement = interpret(
            (FIXTURES / "sample_zip_bank.zip").read_bytes(), adapter, gate=OPEN_GATE
        )

        assert statement.row_count == 2
        assert str(statement.transactions[0].amount) == "-42.10"

    def test_nesting_zero_refuses_nested_archive(self):
        inner = io.BytesIO()
        with zipfile.ZipFile(inner, "w") as archive:
            archive.writestr("rows.csv", "Date,Amount\n2026-01-02,-1.00\n")
        outer = io.BytesIO()
        with zipfile.ZipFile(outer, "w") as archive:
            archive.writestr("inner.zip", inner.getvalue())

        adapter = _config(
            zip_nesting=0,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        with pytest.raises(AdapterExecutionError, match="nested deeper"):
            interpret(outer.getvalue(), adapter, gate=OPEN_GATE)

    def test_multi_member_archive_keeps_each_file_separate(self):
        """Each archive member is its own statement and has its own header row.

        Concatenating members into one table makes the second file's header a
        data row, so a two-file archive fails with a misleading date error.
        """
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("jan.csv", "Date,Amount,Payee\n02/01/2026,-1.00,A\n")
            archive.writestr("feb.csv", "Date,Amount,Payee\n03/02/2026,-2.00,B\n")
        adapter = _config(
            bank_id="sample_zip_bank",
            column_mapping={
                "date": "Date",
                "amount": "Amount",
                "counterparty": "Payee",
            },
            date_format="%d/%m/%Y",
            zip_nesting=1,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        statement = interpret(buffer.getvalue(), adapter, gate=OPEN_GATE)

        assert statement.row_count == 2
        assert [str(t.amount) for t in statement.transactions] == ["-1.00", "-2.00"]

    def test_nested_archive_budget_counts_all_levels(self):
        """The expansion budget is cumulative across nesting levels.

        Each level stays under the per-level limit while the whole archive
        expands far past it, so a per-level check lets the bomb through.
        """
        chunk = b"0" * (1024 * 1024)
        level = chunk
        for _ in range(3):
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
                for index in range(20):
                    archive.writestr(f"f{index}.bin", level)
            level = buffer.getvalue()
        adapter = _config(
            zip_nesting=3,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        with pytest.raises(AdapterExecutionError, match="budget"):
            interpret(level, adapter, gate=OPEN_GATE)

    def test_rejects_archive_over_entry_budget(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            for index in range(40):
                archive.writestr(f"rows{index}.csv", "Date,Amount\n2026-01-02,-1.00\n")

        adapter = _config(
            zip_nesting=1,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        with pytest.raises(AdapterExecutionError, match="entries"):
            interpret(buffer.getvalue(), adapter, gate=OPEN_GATE)


class TestDeclaredEngines:
    def test_password_reference_without_engine_raises(self):
        adapter = _config(
            password_reference={"store": "config_crypto", "key": "sample"}
        )

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                _csv_bytes("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"),
                adapter,
                gate=OPEN_GATE,
            )
        assert exc_info.value.config_field == "password_reference"
        assert exc_info.value.bank_id == "sample_bank"

    def test_ocr_enabled_without_engine_raises(self):
        adapter = _config(ocr={"enabled": True})

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                _csv_bytes("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"),
                adapter,
                gate=OPEN_GATE,
            )
        assert exc_info.value.config_field == "ocr.enabled"


class TestDeterminism:
    def test_same_input_yields_same_transactions(self):
        data = _csv_bytes("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n")

        first = interpret(data, _config(), gate=OPEN_GATE)
        second = interpret(data, _config(), gate=OPEN_GATE)

        assert first.transactions == second.transactions


class TestDeclarationMismatch:
    def test_missing_declared_column_names_the_field(self):
        data = _csv_bytes("Other,Columns\n2026-01-02,-1.00\n")

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(data, _config(), gate=OPEN_GATE)
        assert exc_info.value.config_field == "column_mapping"

    def test_unmatched_date_names_the_field(self):
        data = _csv_bytes("Transaction Date,Amount,Description\n02/01/2026,-1.00,A\n")

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(data, _config(), gate=OPEN_GATE)
        assert exc_info.value.config_field == "date_format"
