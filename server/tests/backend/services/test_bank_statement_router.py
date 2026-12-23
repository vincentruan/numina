"""Tests for magic-byte adapter routing."""

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterRoutingError
from apps.backend.app.services.bank_statement.registry import BankAdapterConfig
from apps.backend.app.services.bank_statement.router import (
    MagicSignal,
    route_adapter,
    sniff_magic,
)

PDF_BYTES = b"%PDF-1.7\n" + b"0" * 32
ZIP_BYTES = b"PK\x03\x04" + b"0" * 32
XLSX_BYTES = b"PK\x03\x04[Content_Types].xml" + b"0" * 20
CSV_BYTES = b"Transaction Date,Amount,Description\n2026-01-02,-12.50,Coffee\n"


def _config(**overrides) -> BankAdapterConfig:
    base = {
        "bank_id": "sample_bank",
        "display_name": "Sample Bank",
        "from_pattern": r"^statements@sample\.bank$",
        "subject_pattern": r"Monthly Statement",
        "column_mapping": {"date": "Date", "amount": "Amount"},
        "date_format": "%Y-%m-%d",
        "content_formats": ["pdf_table", "csv"],
        "magic_signatures": ["%PDF-", "csv"],
    }
    base.update(overrides)
    return BankAdapterConfig.model_validate(base)


class TestSniffMagic:
    def test_detects_pdf(self):
        assert sniff_magic(PDF_BYTES) is MagicSignal.PDF

    def test_detects_zip(self):
        assert sniff_magic(ZIP_BYTES) is MagicSignal.ZIP

    def test_detects_csv(self):
        assert sniff_magic(CSV_BYTES) is MagicSignal.CSV

    def test_distinguishes_xlsx_from_generic_zip(self):
        assert sniff_magic(XLSX_BYTES) is MagicSignal.XLSX

    def test_rejects_short_input(self):
        with pytest.raises(AdapterRoutingError, match="too short"):
            sniff_magic(b"%PDF-")

    def test_rejects_unknown_content(self):
        with pytest.raises(AdapterRoutingError, match="unrecognised"):
            sniff_magic(b"\x00\x01\x02\x03" + b"0" * 32)


class TestRouteAdapter:
    def test_routes_pdf_content_to_pdf_adapter(self):
        assert (
            route_adapter(PDF_BYTES, None, None, [_config()]).bank_id == "sample_bank"
        )

    def test_magic_bytes_win_over_extension(self):
        # A file named .pdf whose content is a zip must route to the zip adapter.
        pdf_adapter = _config(bank_id="pdf_bank", magic_signatures=["%PDF-"])
        zip_adapter = _config(
            bank_id="zip_bank",
            content_formats=["zip"],
            magic_signatures=["PK\x03\x04"],
        )

        selected = route_adapter(ZIP_BYTES, None, None, [pdf_adapter, zip_adapter])

        assert selected.bank_id == "zip_bank"

    def test_disambiguates_same_format_by_sender(self):
        twin_a = _config(
            bank_id="twin_a",
            from_pattern=r"^statements@twin-a\.bank$",
            subject_pattern="Statement",
        )
        twin_b = _config(
            bank_id="twin_b",
            from_pattern=r"^statements@twin-b\.bank$",
            subject_pattern="Statement",
        )

        selected = route_adapter(
            PDF_BYTES, "statements@twin-b.bank", "Your statement", [twin_a, twin_b]
        )

        assert selected.bank_id == "twin_b"

    def test_raises_when_no_adapter_matches(self):
        csv_only = _config(
            bank_id="csv_bank", content_formats=["csv"], magic_signatures=["csv"]
        )

        with pytest.raises(AdapterRoutingError, match="no adapter"):
            route_adapter(PDF_BYTES, None, None, [csv_only])

    def test_raises_when_sender_does_not_disambiguate(self):
        twin_a = _config(bank_id="twin_a", from_pattern=r"^statements@twin-a\.bank$")
        twin_b = _config(bank_id="twin_b", from_pattern=r"^statements@twin-b\.bank$")

        with pytest.raises(AdapterRoutingError, match="ambiguous"):
            route_adapter(PDF_BYTES, "someone@elsewhere.test", None, [twin_a, twin_b])

    def test_routing_is_deterministic(self):
        configs = [_config()]

        results = {
            route_adapter(PDF_BYTES, None, None, configs).bank_id for _ in range(5)
        }

        assert results == {"sample_bank"}

    def test_raises_for_short_input(self):
        with pytest.raises(AdapterRoutingError):
            route_adapter(b"%PDF-", None, None, [_config()])
