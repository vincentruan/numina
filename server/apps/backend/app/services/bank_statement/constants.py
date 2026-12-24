"""Transaction cost-classification labels.

These three labels are fixed product copy. They must be reproduced exactly —
no re-wording, abbreviation, translation, or added punctuation — because they
appear in the product's taxonomy and in anything that quotes a category back to
a family.
"""

from __future__ import annotations

COST_TAG_SURVIVAL = "生存成本：体面活着的底线"
COST_TAG_INVESTMENT = "投资成本：未来能变现的种子"
COST_TAG_WASTE = "浪费成本：为情绪买单"

COST_TAGS: tuple[str, str, str] = (
    COST_TAG_SURVIVAL,
    COST_TAG_INVESTMENT,
    COST_TAG_WASTE,
)
