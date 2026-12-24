"""Tests for magic-byte adapter routing."""

import pytest

from apps.backend.app.services.bank_statement.errors import AdapterRoutingError
from apps.backend.app.services.bank_statement.router import (
    EmailHeaders,
    route_adapter,
    sniff_magic,
)
from apps.backend.app.services.bank_statement.taxonomy import MagicSignal
from tests.backend.services.bank_statement_conftest import ROUTER_CSV_BYTES, make_config

PDF_BYTES = b"%PDF-1.7\n" + b"0" * 32
ZIP_BYTES = b"PK\x03\x04" + b"0" * 32
XLSX_BYTES = b"PK\x03\x04[Content_Types].xml" + b"0" * 20
NO_HEADERS = EmailHeaders()


class TestSniffMagic:
    def test_detects_pdf(self):
        assert sniff_magic(PDF_BYTES) is MagicSignal.PDF

    def test_detects_zip(self):
        assert sniff_magic(ZIP_BYTES) is MagicSignal.ZIP

    def test_detects_csv(self):
        assert sniff_magic(ROUTER_CSV_BYTES) is MagicSignal.CSV

    def test_distinguishes_xlsx_from_generic_zip(self):
        assert sniff_magic(XLSX_BYTES) is MagicSignal.XLSX

    def test_rejects_short_input(self):
        with pytest.raises(AdapterRoutingError, match="too short") as exc_info:
            sniff_magic(b"%PDF-")
        assert exc_info.value.magic_signal == MagicSignal.UNKNOWN.value
        assert exc_info.value.reason

    def test_rejects_unknown_content(self):
        with pytest.raises(AdapterRoutingError, match="unrecognised") as exc_info:
            sniff_magic(b"\x00\x01\x02\x03" + b"0" * 32)
        assert exc_info.value.magic_signal == MagicSignal.UNKNOWN.value
        assert exc_info.value.reason


class TestRouteAdapter:
    def test_routes_pdf_content_to_pdf_adapter(self):
        assert route_adapter(PDF_BYTES, NO_HEADERS, [make_config()]).bank_id == (
            "sample_bank"
        )

    def test_magic_bytes_win_over_extension(self):
        # A file named .pdf whose content is a zip must route to the zip adapter.
        pdf_adapter = make_config(bank_id="pdf_bank", magic_signatures=["%PDF-"])
        zip_adapter = make_config(
            bank_id="zip_bank",
            content_formats=["zip"],
            magic_signatures=["PK\x03\x04"],
        )

        selected = route_adapter(ZIP_BYTES, NO_HEADERS, [pdf_adapter, zip_adapter])

        assert selected.bank_id == "zip_bank"

    def test_disambiguates_same_format_by_sender(self):
        twin_a = make_config(
            bank_id="twin_a",
            from_pattern=r"^statements@twin-a\.bank$",
            subject_pattern="Statement",
        )
        twin_b = make_config(
            bank_id="twin_b",
            from_pattern=r"^statements@twin-b\.bank$",
            subject_pattern="Statement",
        )

        selected = route_adapter(
            PDF_BYTES,
            EmailHeaders("statements@twin-b.bank", "Your statement"),
            [twin_a, twin_b],
        )

        assert selected.bank_id == "twin_b"

    def test_raises_when_no_adapter_matches(self):
        csv_only = make_config(
            bank_id="csv_bank", content_formats=["csv"], magic_signatures=["csv"]
        )

        with pytest.raises(AdapterRoutingError, match="no adapter") as exc_info:
            route_adapter(PDF_BYTES, NO_HEADERS, [csv_only])
        assert exc_info.value.reason

    def test_raises_when_sender_does_not_disambiguate(self):
        twin_a = make_config(
            bank_id="twin_a", from_pattern=r"^statements@twin-a\.bank$"
        )
        twin_b = make_config(
            bank_id="twin_b", from_pattern=r"^statements@twin-b\.bank$"
        )

        with pytest.raises(AdapterRoutingError, match="ambiguous") as exc_info:
            route_adapter(
                PDF_BYTES, EmailHeaders("someone@elsewhere.test"), [twin_a, twin_b]
            )
        assert exc_info.value.reason

    def test_routing_is_deterministic(self):
        configs = [make_config()]

        results = {
            route_adapter(PDF_BYTES, NO_HEADERS, configs).bank_id for _ in range(5)
        }

        assert results == {"sample_bank"}

    def test_raises_for_short_input(self):
        with pytest.raises(AdapterRoutingError):
            route_adapter(b"%PDF-", NO_HEADERS, [make_config()])
