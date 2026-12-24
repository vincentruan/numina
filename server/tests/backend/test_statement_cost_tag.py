"""Cost-tag dimension contract: verbatim labels, structured items, soft scores."""

import pytest

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
    COST_TAGS,
    MAX_COST_TAGS,
    SHORT_TO_FULL,
    build_cost_tag_items,
    map_full_to_short,
    map_short_to_full,
    normalize_cost_tag_input,
    validate_cost_tag_items,
    validate_cost_tag_scores,
)


def _scores(**overrides):
    values = {
        COST_TAG_SURVIVAL: 0.3,
        COST_TAG_INVESTMENT: 0.2,
        COST_TAG_WASTE: 0.5,
    }
    values.update(overrides)
    return values


def _item(tag=COST_TAG_SURVIVAL, priority=1, confidence=0.8):
    return {"tag": tag, "priority": priority, "confidence": confidence}


class TestShortToFullMapping:
    def test_three_short_tokens_map_to_verbatim_labels(self):
        assert map_short_to_full(["生存"]) == [COST_TAG_SURVIVAL]
        assert map_short_to_full(["投资"]) == [COST_TAG_INVESTMENT]
        assert map_short_to_full(["浪费"]) == [COST_TAG_WASTE]
        assert set(SHORT_TO_FULL.values()) == set(COST_TAGS)

    def test_unknown_short_token_produces_no_cost_tag(self):
        assert map_short_to_full(["未知"]) == []
        assert map_short_to_full(["survival", "未知", "生存成本"]) == []

    def test_multiple_short_tokens_map_to_all_selected_tags(self):
        assert map_short_to_full(["浪费", "生存"]) == [
            COST_TAG_SURVIVAL,
            COST_TAG_WASTE,
        ]


class TestStructuredItems:
    def test_empty_selection_is_allowed(self):
        assert validate_cost_tag_items(None) == []
        assert validate_cost_tag_items([]) == []

    def test_three_tags_allowed_and_beyond_cap_rejected(self):
        items = [
            _item(COST_TAG_SURVIVAL, 1, 0.9),
            _item(COST_TAG_INVESTMENT, 2, 0.7),
            _item(COST_TAG_WASTE, 3, 0.4),
        ]
        assert len(validate_cost_tag_items(items)) == MAX_COST_TAGS
        with pytest.raises(ValueError):
            validate_cost_tag_items([*items, _item(COST_TAG_WASTE, 4, 0.1)])

    def test_priority_and_confidence_required(self):
        assert validate_cost_tag_items([_item()]) == [_item()]
        with pytest.raises(ValueError):
            validate_cost_tag_items([{"tag": COST_TAG_SURVIVAL, "confidence": 0.8}])
        with pytest.raises(ValueError):
            validate_cost_tag_items([{"tag": COST_TAG_SURVIVAL, "priority": 1}])

    def test_priority_must_be_contiguous_and_unique(self):
        with pytest.raises(ValueError):
            validate_cost_tag_items(
                [
                    _item(COST_TAG_SURVIVAL, 1, 0.9),
                    _item(COST_TAG_WASTE, 3, 0.2),
                ]
            )
        with pytest.raises(ValueError):
            validate_cost_tag_items(
                [
                    _item(COST_TAG_SURVIVAL, 1, 0.9),
                    _item(COST_TAG_WASTE, 1, 0.2),
                ]
            )

    def test_confidence_must_be_within_zero_one(self):
        with pytest.raises(ValueError):
            validate_cost_tag_items([_item(confidence=1.1)])
        with pytest.raises(ValueError):
            validate_cost_tag_items([_item(confidence=-0.1)])

    @pytest.mark.parametrize(
        "rewritten",
        ["生存成本", "浪费成本:为情绪买单", "Waste cost", "情绪买单"],
    )
    def test_rewritten_labels_rejected_not_silently_fixed(self, rewritten):
        with pytest.raises(ValueError):
            validate_cost_tag_items([_item(tag=rewritten)])

    def test_validation_sorts_by_priority(self):
        items = [
            _item(COST_TAG_WASTE, 2, 0.4),
            _item(COST_TAG_SURVIVAL, 1, 0.9),
        ]
        assert [i["priority"] for i in validate_cost_tag_items(items)] == [1, 2]


class TestSoftScores:
    def test_scores_cover_all_three_tags(self):
        assert validate_cost_tag_scores(_scores(), [_item()]) == _scores()

    def test_ambiguous_two_tag_scores_with_one_hard_selection(self):
        scores = _scores(**{COST_TAG_SURVIVAL: 0.6, COST_TAG_WASTE: 0.4})
        items = [_item(COST_TAG_SURVIVAL, 1, 0.6)]
        assert validate_cost_tag_scores(scores, items) == scores

    def test_out_of_range_or_incomplete_scores_rejected(self):
        with pytest.raises(ValueError):
            validate_cost_tag_scores(_scores(**{COST_TAG_SURVIVAL: 1.2}), [_item()])
        with pytest.raises(ValueError):
            validate_cost_tag_scores({COST_TAG_SURVIVAL: 0.5}, [_item()])

    def test_scores_required_when_tags_selected(self):
        with pytest.raises(ValueError):
            validate_cost_tag_scores(None, [_item()])
        with pytest.raises(ValueError):
            validate_cost_tag_scores({}, [_item()])

    def test_scores_may_disagree_with_hard_selection(self):
        scores = _scores(**{COST_TAG_WASTE: 0.9, COST_TAG_SURVIVAL: 0.1})
        assert (
            validate_cost_tag_scores(scores, [_item(COST_TAG_SURVIVAL)])[COST_TAG_WASTE]
            == 0.9
        )


class TestNormalizeInput:
    def test_structured_input_returns_items_and_scores(self):
        items = [_item(COST_TAG_SURVIVAL, 1, 0.8)]
        tags, scores = normalize_cost_tag_input(items, _scores())
        assert tags == items
        assert scores == _scores()

    def test_legacy_string_list_stays_legacy_shape(self):
        tags, scores = normalize_cost_tag_input([COST_TAG_WASTE, COST_TAG_SURVIVAL])
        assert tags == [COST_TAG_SURVIVAL, COST_TAG_WASTE]
        assert scores is None

    def test_legacy_scores_rejected(self):
        with pytest.raises(ValueError):
            normalize_cost_tag_input([COST_TAG_SURVIVAL], _scores())

    def test_structured_without_scores_rejected(self):
        with pytest.raises(ValueError):
            normalize_cost_tag_input([_item()], None)


class TestClassifierOutputConversion:
    def test_ranked_short_tokens_become_structured_items(self):
        items = build_cost_tag_items(
            [
                {"tag": "生存", "confidence": 0.9},
                {"tag": "浪费", "confidence": 0.7},
            ]
        )
        assert items == [
            {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
            {"tag": COST_TAG_WASTE, "priority": 2, "confidence": 0.7},
        ]
        assert validate_cost_tag_items(items) == items

    def test_priority_sorted_by_confidence_with_canonical_tiebreak(self):
        items = build_cost_tag_items(
            [
                {"tag": "浪费", "confidence": 0.5},
                {"tag": "生存", "confidence": 0.5},
                {"tag": "投资", "confidence": 0.9},
            ]
        )
        assert [i["tag"] for i in items] == [
            COST_TAG_INVESTMENT,
            COST_TAG_SURVIVAL,
            COST_TAG_WASTE,
        ]
        assert [i["priority"] for i in items] == [1, 2, 3]

    def test_unknown_or_out_of_vocabulary_token_produces_no_tag(self):
        assert build_cost_tag_items([("未知", 0.9), ("survival", 0.8)]) == []

    def test_missing_confidence_raises_escalation(self):
        with pytest.raises(ValueError):
            build_cost_tag_items([{"tag": "生存"}])

    def test_duplicate_short_token_raises(self):
        with pytest.raises(ValueError):
            build_cost_tag_items([("生存", 0.9), ("生存", 0.5)])

    def test_mapped_items_pass_validation_end_to_end(self):
        items = build_cost_tag_items([("生存", 0.8), ("浪费", 0.6)])
        scores = _scores(**{COST_TAG_SURVIVAL: 0.8, COST_TAG_WASTE: 0.6})
        tags, normalized_scores = normalize_cost_tag_input(items, scores)
        assert tags == items
        assert normalized_scores == scores


class TestFullToShortProjection:
    def test_projection_yields_only_short_tokens(self):
        assert map_full_to_short([COST_TAG_SURVIVAL, COST_TAG_WASTE]) == [
            "生存",
            "浪费",
        ]
        assert map_full_to_short(list(COST_TAGS)) == ["生存", "投资", "浪费"]

    def test_unknown_full_label_raises(self):
        with pytest.raises(ValueError):
            map_full_to_short(["生存成本"])
