"""Tests pinning the three cost-classification labels to their exact text."""

from apps.backend.app.services.bank_statement.constants import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
    COST_TAGS,
)


def test_survival_tag_is_exact():
    assert COST_TAG_SURVIVAL == "生存成本：体面活着的底线"


def test_investment_tag_is_exact():
    assert COST_TAG_INVESTMENT == "投资成本：未来能变现的种子"


def test_waste_tag_is_exact():
    assert COST_TAG_WASTE == "浪费成本：为情绪买单"


def test_tag_set_contains_exactly_the_three_labels():
    assert COST_TAGS == (
        "生存成本：体面活着的底线",
        "投资成本：未来能变现的种子",
        "浪费成本：为情绪买单",
    )
    assert len(set(COST_TAGS)) == 3
