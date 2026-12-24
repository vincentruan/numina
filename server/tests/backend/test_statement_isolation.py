"""Isolation review queue and staged-draft read-back endpoints."""

from datetime import UTC, datetime

from apps.backend.app.constants.statement_tags import CURRENT_CONSENT_VERSION
from apps.backend.app.models.statement_import import StatementImportPreference
from apps.backend.app.services.statement_fixtures import (
    golden_balanced_statement,
    golden_unbalanced_statement,
)
from apps.backend.app.services.statement_import import stage_statement

ISOLATION = "/api/v1/import/isolation"
DRAFTS = "/api/v1/import/drafts"
CONFIRM = "/api/v1/import/confirm"


def _body(resp):
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


def _me(client, headers):
    return _body(client.get("/api/v1/auth/me", headers=headers))


def _grant_consent(db, family_id, user_id):
    db.add(
        StatementImportPreference(
            family_id=family_id,
            enabled=True,
            consent_version=CURRENT_CONSENT_VERSION,
            consented_at=datetime.now(UTC),
            consented_by=user_id,
        )
    )
    db.commit()


class TestIsolationQueue:
    def test_unbalanced_statement_is_listed_open_first(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()

        resp = client.get(ISOLATION, headers=auth_headers)

        assert resp.status_code == 200
        items = _body(resp)
        assert len(items) == 1
        assert items[0]["status"] == "open"
        assert items[0]["computed_balance"] == "-128.40"
        assert items[0]["closing_balance"] == "-100.00"
        assert items[0]["source_filename"] == "cmb-credit-card-2026-12.pdf"

    def test_isolation_response_carries_no_statement_rows(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()

        items = _body(client.get(ISOLATION, headers=auth_headers))

        serialized = str(items[0])
        assert "星巴克" not in serialized
        assert "美团" not in serialized

    def test_isolation_is_family_scoped(
        self, client, auth_headers, second_user_headers, db
    ):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()

        assert _body(client.get(ISOLATION, headers=second_user_headers)) == []

    def test_empty_queue_returns_empty_list(self, client, auth_headers):
        assert _body(client.get(ISOLATION, headers=auth_headers)) == []


class TestDraftReadBack:
    def test_pending_draft_returns_statement_candidates(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        staged = stage_statement(
            db, me["family_id"], me["id"], golden_balanced_statement()
        )
        db.commit()

        resp = client.get(f"{DRAFTS}/{staged['draft_id']}", headers=auth_headers)

        assert resp.status_code == 200
        preview = _body(resp)
        assert preview["draft_id"] == staged["draft_id"]
        assert len(preview["items"]) == 2
        first = preview["items"][0]
        assert first["target_model"] == "statement_transaction"
        assert first["bank"] == "招商银行"
        assert first["amount"] == "-58.40"
        assert first["posting_date"] == "2026-11-03"
        assert first["is_duplicate"] is False

    def test_read_back_candidates_confirm_into_the_ledger(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        staged = stage_statement(
            db, me["family_id"], me["id"], golden_balanced_statement()
        )
        db.commit()
        preview = _body(
            client.get(f"{DRAFTS}/{staged['draft_id']}", headers=auth_headers)
        )

        resp = client.post(
            CONFIRM,
            headers=auth_headers,
            json={"items": preview["items"], "draft_id": preview["draft_id"]},
        )

        assert resp.status_code == 200
        assert _body(resp)["created"] == 2

    def test_other_family_draft_is_not_found(
        self, client, auth_headers, second_user_headers, db
    ):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        staged = stage_statement(
            db, me["family_id"], me["id"], golden_balanced_statement()
        )
        db.commit()

        resp = client.get(f"{DRAFTS}/{staged['draft_id']}", headers=second_user_headers)

        assert resp.status_code == 404

    def test_unknown_draft_is_not_found(self, client, auth_headers):
        resp = client.get(f"{DRAFTS}/999999999", headers=auth_headers)

        assert resp.status_code == 404

    def test_malformed_draft_id_is_not_found(self, client, auth_headers):
        resp = client.get(f"{DRAFTS}/not-an-id", headers=auth_headers)

        assert resp.status_code == 404


class TestIsolationDeviationAndDismiss:
    def test_list_exposes_deviation_direction_below(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()

        items = _body(client.get(ISOLATION, headers=auth_headers))

        assert items[0]["deviation"] == "-28.40"
        assert items[0]["deviation_direction"] == "below"
        assert items[0]["currency"] == "CNY"

    def test_list_exposes_deviation_direction_above(self, client, auth_headers, db):
        from apps.backend.app.services.statement_fixtures import (
            golden_balanced_statement,
        )

        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        statement = golden_balanced_statement()
        statement["closing_balance"] = "-200.00"
        stage_statement(db, me["family_id"], me["id"], statement)
        db.commit()

        items = _body(client.get(ISOLATION, headers=auth_headers))

        assert items[0]["deviation"] == "71.60"
        assert items[0]["deviation_direction"] == "above"

    def test_dismiss_marks_review_dismissed_without_draft(
        self, client, auth_headers, db
    ):
        from apps.backend.app.models.draft_import import DraftImport

        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()
        review_id = _body(client.get(ISOLATION, headers=auth_headers))[0]["id"]

        resp = client.patch(
            f"{ISOLATION}/{review_id}",
            headers=auth_headers,
            json={"status": "dismissed"},
        )

        assert resp.status_code == 200
        assert _body(resp)["status"] == "dismissed"
        assert db.query(DraftImport).count() == 0

    def test_dismissing_closed_review_conflicts(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()
        review_id = _body(client.get(ISOLATION, headers=auth_headers))[0]["id"]
        client.patch(
            f"{ISOLATION}/{review_id}",
            headers=auth_headers,
            json={"status": "dismissed"},
        )

        resp = client.patch(
            f"{ISOLATION}/{review_id}",
            headers=auth_headers,
            json={"status": "dismissed"},
        )

        assert resp.status_code == 409

    def test_other_family_cannot_dismiss(self, client, auth_headers, second_user_headers, db):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()
        review_id = _body(client.get(ISOLATION, headers=auth_headers))[0]["id"]

        resp = client.patch(
            f"{ISOLATION}/{review_id}",
            headers=second_user_headers,
            json={"status": "dismissed"},
        )

        assert resp.status_code == 404

    def test_unknown_review_id_is_not_found(self, client, auth_headers):
        resp = client.patch(
            f"{ISOLATION}/999999999",
            headers=auth_headers,
            json={"status": "dismissed"},
        )

        assert resp.status_code == 404

    def test_dismiss_does_not_touch_other_open_reviews(self, client, auth_headers, db):
        from apps.backend.app.services.statement_fixtures import (
            golden_balanced_statement,
        )

        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        other = golden_balanced_statement()
        other["closing_balance"] = "-200.00"
        stage_statement(db, me["family_id"], me["id"], other)
        db.commit()
        items = _body(client.get(ISOLATION, headers=auth_headers))
        first_id = items[0]["id"]

        client.patch(
            f"{ISOLATION}/{first_id}",
            headers=auth_headers,
            json={"status": "dismissed"},
        )

        after = _body(client.get(ISOLATION, headers=auth_headers))
        statuses = {item["id"]: item["status"] for item in after}
        assert statuses[first_id] == "dismissed"
        assert sorted(statuses.values()) == ["dismissed", "open"]

    def test_open_reviews_still_sort_before_dismissed(self, client, auth_headers, db):
        from apps.backend.app.services.statement_fixtures import (
            golden_balanced_statement,
        )

        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()
        first_id = _body(client.get(ISOLATION, headers=auth_headers))[0]["id"]
        client.patch(
            f"{ISOLATION}/{first_id}",
            headers=auth_headers,
            json={"status": "dismissed"},
        )
        other = golden_balanced_statement()
        other["closing_balance"] = "-200.00"
        stage_statement(db, me["family_id"], me["id"], other)
        db.commit()

        after = _body(client.get(ISOLATION, headers=auth_headers))

        assert [item["status"] for item in after] == ["open", "dismissed"]


    def test_non_numeric_review_id_is_not_found(self, client, auth_headers):
        resp = client.patch(
            f"{ISOLATION}/not-an-id",
            headers=auth_headers,
            json={"status": "dismissed"},
        )

        assert resp.status_code == 404

    def test_invalid_dismiss_status_is_rejected(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        stage_statement(db, me["family_id"], me["id"], golden_unbalanced_statement())
        db.commit()
        review_id = _body(client.get(ISOLATION, headers=auth_headers))[0]["id"]

        resp = client.patch(
            f"{ISOLATION}/{review_id}",
            headers=auth_headers,
            json={"status": "open"},
        )

        assert resp.status_code == 422


class TestIsolationReasonAndExactDirection:
    def test_totals_mismatch_with_zero_deviation_reports_exact_direction(
        self, client, auth_headers, db
    ):
        from decimal import Decimal

        from apps.backend.app.services.statement_fixtures import (
            golden_balanced_statement,
        )

        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        statement = golden_balanced_statement()
        statement["credit_total"] = Decimal("1.00")
        stage_statement(db, me["family_id"], me["id"], statement)
        db.commit()

        items = _body(client.get(ISOLATION, headers=auth_headers))

        assert items[0]["reason"] == "totals_mismatch"
        assert items[0]["deviation"] == "0.00"
        assert items[0]["deviation_direction"] == "exact"

    def test_legacy_review_without_diagnostic_reason_gets_truthful_default(
        self, client, auth_headers, db
    ):
        import json

        from apps.backend.app.models.statement_import import (
            StatementIsolationReview,
        )

        me = _me(client, auth_headers)
        db.add(
            StatementIsolationReview(
                family_id=me["family_id"],
                source_filename="legacy.pdf",
                file_hash="c" * 64,
                opening_balance=None,
                closing_balance=None,
                computed_balance=None,
                diagnostic=json.dumps({"deviation": None}),
                status="open",
            )
        )
        db.commit()

        items = _body(client.get(ISOLATION, headers=auth_headers))

        assert items[0]["reason"] == "missing_balance"

    def test_foreign_currency_diagnostic_carries_no_statement_rows(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)
        _grant_consent(db, me["family_id"], me["id"])
        statement = golden_unbalanced_statement()
        statement["currency"] = "CNY"
        statement["transactions"] = [
            dict(tx, currency="USD") for tx in statement["transactions"]
        ]
        stage_statement(db, me["family_id"], me["id"], statement)
        db.commit()

        items = _body(client.get(ISOLATION, headers=auth_headers))

        assert items[0]["reason"] == "foreign_currency"
        serialized = str(items[0])
        assert "星巴克" not in serialized
        assert "美团" not in serialized
