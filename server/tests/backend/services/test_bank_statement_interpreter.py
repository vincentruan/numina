"""Tests for the generic interpreter."""

import io
import zipfile
from decimal import Decimal
from pathlib import Path

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterExecutionError
from apps.backend.app.services.bank_statement.interpreter import (
    StatementBalance,
    interpret,
)
from tests.backend.services.bank_statement_conftest import OPEN_GATE, make_config

FIXTURES = Path(__file__).parent.parent / "fixtures" / "bank_statements"


def _csv_bytes(text: str) -> bytes:
    return text.encode("utf-8")


class TestInterpretCsv:
    def test_parses_rows_into_transactions(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n"
            "2026-01-02,-12.50,Coffee Shop\n"
            '2026-01-05,"3,250.00",Salary\n'
        )

        statement = interpret(data, make_config(), gate=OPEN_GATE)

        assert statement.source.row_count == 2
        assert str(statement.transactions[0].amount) == "-12.50"
        assert str(statement.transactions[1].amount) == "3250.00"
        assert statement.transactions[1].counterparty == "Salary"
        assert statement.source.bank_id == "sample_bank"

    def test_skips_blank_rows(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n,, \n"
        )

        assert interpret(data, make_config(), gate=OPEN_GATE).source.row_count == 1

    def test_result_carries_no_raw_statement_body(self):
        raw_line = "2026-01-02,-1.00,SECRET"
        data = _csv_bytes(f"Transaction Date,Amount,Description\n{raw_line}\n")

        statement = interpret(data, make_config(), gate=OPEN_GATE)

        # Normalised values may appear; the raw statement body must not.
        assert raw_line not in repr(statement)
        assert "Transaction Date" not in repr(statement)
        assert not any(
            isinstance(getattr(statement, f), bytes) for f in vars(statement)
        )


class TestInterpretPdf:
    def test_parses_table_from_text_pdf(self):
        from apps.backend.app.services.bank_statement.registry import (
            default_registry_dir,
            load_registry,
        )

        config = {
            item.bank_id: item for item in load_registry(default_registry_dir())
        }["sample_bank"]
        statement = interpret(
            (FIXTURES / "sample_bank.pdf").read_bytes(), config, gate=OPEN_GATE
        )

        assert statement.source.row_count == 3
        assert str(statement.transactions[0].amount) == "-12.50"
        assert statement.balance is not None
        assert str(statement.balance.opening_balance) == "1000.00"

    def test_raises_when_pdf_has_no_table(self):
        import pymupdf

        document = pymupdf.open()
        page = document.new_page()
        page.insert_text(pymupdf.Point(50, 50), "no table here", fontsize=10)
        buffer = io.BytesIO()
        document.save(buffer)
        document.close()

        with pytest.raises(AdapterExecutionError, match="OCR"):
            interpret(buffer.getvalue(), make_config(), gate=OPEN_GATE)


class TestInterpretXlsx:
    def test_parses_workbook(self):
        adapter = make_config(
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

        assert statement.source.row_count == 2
        assert str(statement.transactions[0].amount) == "-7.25"
        assert str(statement.transactions[1].amount) == "120.00"


class TestInterpretZip:
    def test_unpacks_and_parses_nested_payload(self):
        adapter = make_config(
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

        assert statement.source.row_count == 2
        assert str(statement.transactions[0].amount) == "-42.10"

    def test_nesting_zero_refuses_nested_archive(self):
        inner = io.BytesIO()
        with zipfile.ZipFile(inner, "w") as archive:
            archive.writestr("rows.csv", "Date,Amount\n2026-01-02,-1.00\n")
        outer = io.BytesIO()
        with zipfile.ZipFile(outer, "w") as archive:
            archive.writestr("inner.zip", inner.getvalue())

        adapter = make_config(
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
        adapter = make_config(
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

        assert statement.source.row_count == 2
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
        adapter = make_config(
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

        adapter = make_config(
            zip_nesting=1,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        with pytest.raises(AdapterExecutionError, match="entries"):
            interpret(buffer.getvalue(), adapter, gate=OPEN_GATE)

    def test_rejects_zip_nesting_above_safety_cap(self):
        adapter = make_config(
            zip_nesting=5,
            content_formats=["zip", "csv"],
            magic_signatures=["PK\x03\x04"],
        )

        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("rows.csv", "Date,Amount\n2026-01-02,-1.00\n")

        with pytest.raises(AdapterExecutionError, match="zip_nesting"):
            interpret(buffer.getvalue(), adapter, gate=OPEN_GATE)

    def test_rejects_input_over_size_cap(self):
        from apps.backend.app.services.bank_statement.extractors import MAX_INPUT_BYTES

        with pytest.raises(AdapterExecutionError, match="exceeds"):
            interpret(b"\x00" * (MAX_INPUT_BYTES + 1), make_config(), gate=OPEN_GATE)


class TestDeclaredEngines:
    def test_password_reference_without_engine_raises(self):
        adapter = make_config(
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
        adapter = make_config(ocr={"enabled": True})

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                _csv_bytes("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"),
                adapter,
                gate=OPEN_GATE,
            )
        assert exc_info.value.config_field == "ocr.enabled"


class TestDeterminism:
    def test_same_input_yields_same_source_and_transactions(self):
        data = _csv_bytes("Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n")

        first = interpret(data, make_config(), gate=OPEN_GATE)
        second = interpret(data, make_config(), gate=OPEN_GATE)

        assert first.source == second.source
        assert first.transactions == second.transactions


class TestDeclarationMismatch:
    def test_missing_declared_column_names_the_field(self):
        data = _csv_bytes("Other,Columns\n2026-01-02,-1.00\n")

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(data, make_config(), gate=OPEN_GATE)
        assert exc_info.value.config_field == "column_mapping"

    def test_unmatched_date_names_the_field(self):
        data = _csv_bytes("Transaction Date,Amount,Description\n02/01/2026,-1.00,A\n")

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(data, make_config(), gate=OPEN_GATE)
        assert exc_info.value.config_field == "date_format"


class TestZipMemberErrors:
    """Every parse failure must name the bank and the config item (R5)."""

    def _zip_bytes(self, name: str, payload: bytes) -> bytes:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr(name, payload)
        return buffer.getvalue()

    def _zip_adapter(self, **overrides):
        base = {
            "zip_nesting": 1,
            "content_formats": ["zip", "csv"],
            "magic_signatures": ["PK\x03\x04"],
        }
        base.update(overrides)
        return make_config(**base)

    def test_unclassifiable_member_names_bank(self):
        from apps.backend.app.services.bank_statement.errors import AdapterRoutingError

        with pytest.raises(AdapterRoutingError) as exc_info:
            interpret(
                self._zip_bytes("tiny.bin", b"abc"),
                self._zip_adapter(),
                gate=OPEN_GATE,
            )
        assert exc_info.value.bank_id == "sample_bank"

    def test_unreadable_nested_zip_names_content_formats(self):
        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                self._zip_bytes("thing.zip", b"PK\x03\x04" + b"0" * 40),
                self._zip_adapter(zip_nesting=2),
                gate=OPEN_GATE,
            )
        assert exc_info.value.bank_id == "sample_bank"
        assert exc_info.value.config_field == "content_formats"

    def test_too_deep_nesting_names_zip_nesting(self):
        inner = self._zip_bytes("rows.csv", b"Date,Amount\n02/01/2026,-1.00\n")
        outer = self._zip_bytes("inner.zip", inner)

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(outer, self._zip_adapter(zip_nesting=0), gate=OPEN_GATE)
        assert exc_info.value.config_field == "zip_nesting"


class TestShortRows:
    def test_short_row_for_declared_counterparty_names_column_mapping(self):
        adapter = make_config(
            column_mapping={
                "date": "Date",
                "amount": "Amount",
                "counterparty": "Memo",
            },
            content_formats=["csv"],
            magic_signatures=["csv"],
        )

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(b"Date,Amount,Memo\n2026-01-02,-1.00\n", adapter, gate=OPEN_GATE)
        assert exc_info.value.config_field == "column_mapping"


class TestBalanceSummary:
    _LABELS = {
        "opening_balance": "Opening Balance",
        "closing_balance": "Closing Balance",
        "debit_total": "Debit Total",
        "credit_total": "Credit Total",
    }

    def test_extracts_all_four_quantities_and_skips_summary_rows(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n"
            "2026-01-02,-12.50,Coffee Shop\n"
            "Opening Balance,1000.00\n"
            "Closing Balance,987.50\n"
            "Debit Total,12.50\n"
            "Credit Total,0.00\n"
        )

        statement = interpret(
            data, make_config(balance_summary=self._LABELS), gate=OPEN_GATE
        )

        assert statement.source.row_count == 1
        assert statement.transactions[0].amount == Decimal("-12.50")
        assert statement.balance == StatementBalance(
            opening_balance=Decimal("1000.00"),
            closing_balance=Decimal("987.50"),
            debit_total=Decimal("12.50"),
            credit_total=Decimal("0.00"),
        )

    def test_label_match_ignores_case_and_whitespace_and_skips_empty_cells(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n"
            "2026-01-02,-1.00,A\n"
            "  closing balance ,, 5.00 \n"
        )

        statement = interpret(
            data,
            make_config(balance_summary={"closing_balance": "Closing Balance"}),
            gate=OPEN_GATE,
        )

        assert statement.source.row_count == 1
        assert statement.balance == StatementBalance(
            closing_balance=Decimal("5.00")
        )

    def test_undeclared_balance_summary_leaves_balance_none(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n2026-01-02,-1.00,A\n"
        )

        statement = interpret(data, make_config(), gate=OPEN_GATE)

        assert statement.balance is None

    def test_bad_summary_value_names_number_format(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n"
            "2026-01-02,-1.00,A\n"
            "Opening Balance,not-a-number\n"
        )

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                data,
                make_config(balance_summary={"opening_balance": "Opening Balance"}),
                gate=OPEN_GATE,
            )
        assert exc_info.value.config_field == "number_format"

    def test_summary_label_without_a_value_names_balance_summary(self):
        data = _csv_bytes(
            "Transaction Date,Amount,Description\n"
            "2026-01-02,-1.00,A\n"
            "Opening Balance\n"
        )

        with pytest.raises(AdapterExecutionError) as exc_info:
            interpret(
                data,
                make_config(balance_summary={"opening_balance": "Opening Balance"}),
                gate=OPEN_GATE,
            )
        assert exc_info.value.config_field == "balance_summary"
