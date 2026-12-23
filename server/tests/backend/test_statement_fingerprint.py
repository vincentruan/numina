"""Fingerprint normalization and verbatim cost-label tests."""

from datetime import date, datetime
from decimal import Decimal

import pytest

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
    COST_TAGS,
    validate_cost_tags,
)
from apps.backend.app.services.statement_fingerprint import (
    compute_fingerprint,
    normalize_amount,
    normalize_bank,
    normalize_counterparty,
    normalize_posting_date,
)

_DATE = date(2026, 12, 1)
_AMOUNT = Decimal("-128.40")
_MERCHANT = "星巴克咖啡"


def _fp(**overrides):
    values = {
        "bank": "招商银行",
        "posting_date": _DATE,
        "amount": _AMOUNT,
        "counterparty": _MERCHANT,
    }
    values.update(overrides)
    return compute_fingerprint(**values)


class TestFingerprintStability:
    def test_same_transaction_same_fingerprint(self):
        assert _fp() == _fp()

    def test_fingerprint_is_sha256_hex(self):
        fingerprint = _fp()
        assert len(fingerprint) == 64
        int(fingerprint, 16)

    def test_counterparty_writing_form_does_not_change_fingerprint(self):
        # Punctuation and case carry no identity: these all collapse to
        # "星巴克咖啡" (punctuation is dropped without inserting a space).
        variants = [
            "星巴克咖啡",
            "星巴克-咖啡",
            "星巴克，咖啡",
            "星巴克（咖啡）",
            "星巴克咖啡。",
        ]
        assert {_fp(counterparty=v) for v in variants} == {
            _fp(counterparty="星巴克咖啡")
        }
        # Case and full-width forms collapse to the same ASCII form.
        assert _fp(counterparty="STARBUCKS COFFEE") == _fp(
            counterparty="ｓｔａｒｂｕｃｋｓ ｃｏｆｆｅｅ"
        )

    def test_whitespace_separates_words(self):
        # A space is a word boundary, not punctuation: "A B" and "AB" are
        # different counterparties and must not collide.
        assert _fp(counterparty="AB") != _fp(counterparty="A B")
        # Runs of whitespace collapse to one space.
        assert _fp(counterparty="A B") == _fp(counterparty="A  B")
        assert _fp(counterparty="A-B") == _fp(counterparty="AB")
        # Punctuation is dropped, not turned into a space: "A-B C" -> "ab c".
        assert _fp(counterparty="A-B C") == _fp(counterparty="ab c")

    def test_ascii_case_and_spacing_collapse(self):
        assert _fp(counterparty="STARBUCKS COFFEE") == _fp(
            counterparty="starbucks  coffee"
        )

    def test_amount_and_date_are_part_of_identity(self):
        assert _fp() != _fp(amount=Decimal("-128.41"))
        assert _fp() != _fp(posting_date=date(2026, 12, 2))

    def test_bank_alias_collapses_to_canonical(self):
        assert _fp(bank="工行") == _fp(bank="中国工商银行")


class TestNormalization:
    def test_amount_trailing_zero_is_insignificant(self):
        assert normalize_amount("1.1") == normalize_amount("1.10")
        assert normalize_amount(1.1) == normalize_amount("1.10")

    def test_amount_rounds_half_up_to_cents(self):
        assert normalize_amount("1.005") == normalize_amount("1.01")

    def test_amount_keeps_sign(self):
        assert normalize_amount("-5.00") == "-5.00"
        assert normalize_amount("-5") != normalize_amount("5")

    def test_posting_date_separators(self):
        expected = date(2026, 12, 1)
        assert normalize_posting_date("2026-12-01") == expected
        assert normalize_posting_date("2026/12/01") == expected
        assert normalize_posting_date("2026.12.01") == expected
        assert normalize_posting_date(datetime(2026, 12, 1, 9, 30)) == expected

    def test_unparseable_posting_date_raises(self):
        with pytest.raises(ValueError):
            normalize_posting_date("not-a-date")

    @pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity", "abc", ""])
    def test_non_finite_or_unparseable_amount_raises(self, bad):
        with pytest.raises(ValueError):
            normalize_amount(bad)

    def test_empty_bank_or_counterparty_raises(self):
        with pytest.raises(ValueError):
            normalize_bank("  ")
        with pytest.raises(ValueError):
            normalize_counterparty("---")


class TestCostTags:
    def test_labels_are_verbatim(self):
        assert COST_TAG_SURVIVAL == "生存成本：体面活着的底线"
        assert COST_TAG_INVESTMENT == "投资成本：未来能变现的种子"
        assert COST_TAG_WASTE == "浪费成本：为情绪买单"
        assert COST_TAGS == (COST_TAG_SURVIVAL, COST_TAG_INVESTMENT, COST_TAG_WASTE)

    def test_empty_selection_is_allowed(self):
        assert validate_cost_tags(None) == []
        assert validate_cost_tags([]) == []

    def test_single_and_multiple_selection(self):
        assert validate_cost_tags([COST_TAG_WASTE]) == [COST_TAG_WASTE]
        assert validate_cost_tags([COST_TAG_WASTE, COST_TAG_SURVIVAL]) == [
            COST_TAG_SURVIVAL,
            COST_TAG_WASTE,
        ]

    def test_all_three_allowed_fourth_rejected(self):
        assert validate_cost_tags(list(COST_TAGS)) == list(COST_TAGS)
        with pytest.raises(ValueError):
            validate_cost_tags([*COST_TAGS, COST_TAG_WASTE])

    def test_duplicate_rejected(self):
        with pytest.raises(ValueError):
            validate_cost_tags([COST_TAG_SURVIVAL, COST_TAG_SURVIVAL])

    @pytest.mark.parametrize(
        "rewritten",
        [
            "浪费成本",
            "浪费成本:为情绪买单",
            "浪费成本：为情绪买单 ",
            "Waste cost",
            "情绪买单",
        ],
    )
    def test_rewritten_or_abbreviated_label_rejected(self, rewritten):
        with pytest.raises(ValueError):
            validate_cost_tags([rewritten])
