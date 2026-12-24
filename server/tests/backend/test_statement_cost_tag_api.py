"""HTTP boundary for the structured cost-tag dimension."""

from datetime import UTC, datetime

import pytest

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
)
from apps.backend.app.models.statement_transaction import StatementTransaction
from apps.backend.app.routers.import_report import ImportPreviewItem
from apps.backend.app.services.statement_fixtures import golden_balanced_statement
from apps.backend.app.services.statement_import import stage_statement

CONFIRM = "/api/v1/import/confirm"
DRAFTS = "/api/v1/import/drafts"

_ITEMS = [
    {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
    {"tag": COST_TAG_WASTE, "priority": 2, "confidence": 0.6},
]
_SCORES = {
    COST_TAG_SURVIVAL: 0.9,
    COST_TAG_INVESTMENT: 0.1,
    COST_TAG_WASTE: 0.6,
}


def _body(resp):
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


def _me(client, headers):
    return _body(client.get("/api/v1/auth/me", headers=headers))


def _item(**overrides):
    values = {
        "temp_id": "tmp_ct_1",
        "name": "星巴克咖啡",
        "target_model": "statement_transaction",
        "bank": "招商银行",
        "posting_date": "2026-11-03",
        "amount": "-58.40",
        "counterparty": "星巴克咖啡",
        "currency": "CNY",
    }
    values.update(overrides)
    return values


def _confirm(client, headers, items):
    return client.post(CONFIRM, headers=headers, json={"items": items})


def _rows(db, family_id):
    return (
        db.query(StatementTransaction)
        .filter(StatementTransaction.family_id == family_id)
        .all()
    )


def _statement_with_cost_tags():
    statement = golden_balanced_statement()
    statement["transactions"][0]["cost_tag"] = _ITEMS
    statement["transactions"][0]["cost_tag_scores"] = _SCORES
    return statement


class TestDraftPreviewReadBack:
    def test_staged_draft_round_trips_structured_cost_tag(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])
        staged = stage_statement(
            db, me["family_id"], me["id"], _statement_with_cost_tags()
        )
        assert staged["staged"] is True

        resp = client.get(f"{DRAFTS}/{staged['draft_id']}", headers=auth_headers)

        assert resp.status_code == 200
        items = _body(resp)["items"]
        first = items[0]
        assert first["cost_tag"] == _ITEMS
        assert first["cost_tag_scores"] == _SCORES


class TestConfirmCostTagDimension:
    def test_structured_cost_tag_persists(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=_ITEMS, cost_tag_scores=_SCORES)],
        )

        assert resp.status_code == 200
        assert _body(resp)["items"][0]["status"] == "created"
        row = _rows(db, me["family_id"])[0]
        assert row.get_cost_tag_items() == _ITEMS
        assert row.get_cost_tag_scores() == _SCORES

    def test_preview_item_keeps_category_hint_and_cost_tag_side_by_side(self):
        item = ImportPreviewItem(
            temp_id="tmp_1",
            name="星巴克",
            target_model="statement_transaction",
            category_hint="餐饮",
            liability_category="credit_card",
            cost_tag=_ITEMS,
            cost_tag_scores=_SCORES,
        )
        assert item.category_hint == "餐饮"
        assert item.liability_category == "credit_card"
        assert [entry.tag for entry in item.cost_tag if not isinstance(entry, str)] == [
            COST_TAG_SURVIVAL,
            COST_TAG_WASTE,
        ]

    def test_legacy_string_cost_tags_still_accepted(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=[COST_TAG_WASTE, COST_TAG_SURVIVAL])],
        )

        assert resp.status_code == 200
        assert _body(resp)["items"][0]["status"] == "created"
        row = _rows(db, me["family_id"])[0]
        assert row.get_cost_tags() == [COST_TAG_SURVIVAL, COST_TAG_WASTE]
        assert row.get_cost_tag_scores() == {}

    def test_rewritten_label_rejected_not_silently_fixed(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        resp = _confirm(
            client,
            auth_headers,
            [
                _item(
                    cost_tag=[
                        {"tag": "生存成本", "priority": 1, "confidence": 0.9},
                    ],
                    cost_tag_scores=_SCORES,
                )
            ],
        )

        assert resp.status_code == 422
        assert _rows(db, me["family_id"]) == []

    def test_missing_confidence_rejected_at_boundary(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        resp = _confirm(
            client,
            auth_headers,
            [
                _item(
                    cost_tag=[{"tag": COST_TAG_SURVIVAL, "priority": 1}],
                    cost_tag_scores=_SCORES,
                )
            ],
        )

        assert resp.status_code == 422


class TestCostTagBoundaryStrictness:
    @pytest.mark.parametrize(
        "bad_entry",
        [
            {"tag": COST_TAG_SURVIVAL, "priority": True, "confidence": 0.9},
            {"tag": COST_TAG_SURVIVAL, "priority": "1", "confidence": 0.9},
            {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": True},
            {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": "0.9"},
        ],
    )
    def test_bool_or_numeric_string_priority_confidence_rejected(
        self, client, auth_headers, db, bad_entry, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=[bad_entry], cost_tag_scores=_SCORES)],
        )

        assert resp.status_code == 422

    @pytest.mark.parametrize("bad_score", [True, "0.5"])
    def test_bool_or_numeric_string_scores_rejected(
        self, client, auth_headers, db, bad_score, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])
        scores = dict(_SCORES)
        scores[COST_TAG_SURVIVAL] = bad_score

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=_ITEMS, cost_tag_scores=scores)],
        )

        assert resp.status_code == 422


class TestCostTagBoundarySemantics:
    @pytest.mark.parametrize(
        "bad_items",
        [
            [
                {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
                {"tag": COST_TAG_WASTE, "priority": 3, "confidence": 0.2},
            ],
            [
                {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
                {"tag": COST_TAG_WASTE, "priority": 1, "confidence": 0.2},
            ],
            [{"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 1.5}],
            [{"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": -0.1}],
        ],
    )
    def test_noncontiguous_priority_or_out_of_range_confidence_rejected(
        self, client, auth_headers, db, bad_items, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=bad_items, cost_tag_scores=_SCORES)],
        )

        assert resp.status_code == 422

    def test_scores_out_of_range_rejected(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])
        scores = dict(_SCORES)
        scores[COST_TAG_SURVIVAL] = 1.2

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=_ITEMS, cost_tag_scores=scores)],
        )

        assert resp.status_code == 422


class TestConfirmConsentGate:
    def test_inactive_family_writes_zero_cost_tags(self, client, auth_headers, db):
        me = _me(client, auth_headers)

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=_ITEMS, cost_tag_scores=_SCORES)],
        )

        assert resp.status_code == 200
        assert _body(resp)["items"][0]["status"] == "created"
        row = _rows(db, me["family_id"])[0]
        assert row.get_cost_tag_items() == []
        assert row.get_cost_tag_scores() == {}

    @pytest.mark.parametrize(
        "overrides",
        [
            {"enabled": False},
            {"revoked_at": datetime.now(UTC)},
            {"consent_version": "v0"},
        ],
    )
    def test_disabled_or_revoked_family_writes_zero_cost_tags(
        self, client, auth_headers, db, overrides, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"], **overrides)

        resp = _confirm(
            client,
            auth_headers,
            [_item(cost_tag=_ITEMS, cost_tag_scores=_SCORES)],
        )

        assert resp.status_code == 200
        row = _rows(db, me["family_id"])[0]
        assert row.get_cost_tag_items() == []
        assert row.get_cost_tag_scores() == {}
