"""Verbatim cost labels and consent version for statement import.

The three labels are product copy. They are used verbatim — never reworded,
abbreviated, translated, or reordered — so they live here as constants
rather than being assembled at call sites.
"""

COST_TAG_SURVIVAL = "生存成本：体面活着的底线"
COST_TAG_INVESTMENT = "投资成本：未来能变现的种子"
COST_TAG_WASTE = "浪费成本：为情绪买单"

COST_TAGS: tuple[str, ...] = (
    COST_TAG_SURVIVAL,
    COST_TAG_INVESTMENT,
    COST_TAG_WASTE,
)

MAX_COST_TAGS = len(COST_TAGS)

# Current privacy-agreement version a family must have consented to before
# statement collection may run. Bump when the agreement text changes.
CURRENT_CONSENT_VERSION = "v1"


def validate_cost_tags(values: list[str] | None) -> list[str]:
    """Validate 0–3 verbatim cost labels.

    Returns the labels in the canonical ``COST_TAGS`` order so the stored
    representation is stable regardless of selection order.
    """
    if not values:
        return []
    unknown = [value for value in values if value not in COST_TAGS]
    if unknown:
        raise ValueError(f"unknown cost tag: {unknown[0]!r}")
    if len(set(values)) != len(values):
        raise ValueError("duplicate cost tag")
    if len(values) > MAX_COST_TAGS:
        raise ValueError(f"at most {MAX_COST_TAGS} cost tags are allowed")
    return [tag for tag in COST_TAGS if tag in values]
