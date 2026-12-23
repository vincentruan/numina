"""Statement import orchestration: consent gate, balance gate, staging."""

from datetime import UTC, datetime
from decimal import Decimal

import pytest

from apps.backend.app.constants.statement_tags import (
    COST_TAG_SURVIVAL,
    CURRENT_CONSENT_VERSION,
)
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.statement_import import (
    StatementImportPreference,
    StatementIsolationReview,
)
from apps.backend.app.models.statement_transaction import StatementTransaction
from apps.backend.app.services.statement_fingerprint import compute_fingerprint
from apps.backend.app.services.statement_fixtures import (
    golden_balanced_statement,
    golden_unbalanced_statement,
)
from apps.backend.app.services.statement_import import (
    TARGET_MODEL,
    build_model_payload,
    collect_and_stage,
    get_preference,
    is_active,
    stage_statement,
    validate_balance,
)

FAMILY_ID = 7_000_001
USER_ID = 7_000_002


def _preference(db, **overrides):
    values = {
        "family_id": FAMILY_ID,
        "enabled": True,
        "consent_version": CURRENT_CONSENT_VERSION,
        "consented_at": datetime.now(UTC),
        "consented_by": USER_ID,
        "revoked_at": None,
    }
    values.update(overrides)
    pref = StatementImportPreference(**values)
    db.add(pref)
    db.flush()
    return pref


def _drafts(db):
    return db.query(DraftImport).filter(DraftImport.family_id == FAMILY_ID).all()


class TestConsentGate:
    def test_missing_preference_is_inactive(self):
        assert is_active(None) is False

    def test_enabled_and_consented_is_active(self, db):
        assert is_active(_preference(db)) is True

    @pytest.mark.parametrize(
        "overrides",
        [
            {"enabled": False},
            {"consented_at": None},
            {"consented_by": None},
            {"revoked_at": datetime.now(UTC)},
            {"consent_version": "v0"},
        ],
    )
    def test_incomplete_or_stale_consent_is_inactive(self, db, overrides):
        assert is_active(_preference(db, **overrides)) is False

    def test_no_preference_means_no_collection(self, db):
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result == {"staged": False, "reason": "not_enabled"}
        assert _drafts(db) == []
        assert db.query(StatementIsolationReview).count() == 0

    def test_revoked_stops_collection(self, db):
        _preference(db, revoked_at=datetime.now(UTC))

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is False
        assert _drafts(db) == []


class TestBalanceGate:
    def test_reconciling_statement_passes(self):
        statement = golden_balanced_statement()
        balanced, computed, deviation = validate_balance(
            statement["opening_balance"],
            statement["transactions"],
            statement["closing_balance"],
        )

        assert balanced is True
        assert computed == Decimal("-128.40")
        assert deviation == Decimal("0.00")

    def test_unreconciled_statement_fails_with_deviation(self):
        statement = golden_unbalanced_statement()
        balanced, computed, deviation = validate_balance(
            statement["opening_balance"],
            statement["transactions"],
            statement["closing_balance"],
        )

        assert balanced is False
        assert computed == Decimal("-128.40")
        assert deviation == Decimal("-28.40")

    def test_income_and_expense_net_out(self):
        balanced, _, _ = validate_balance(
            "1000.00",
            [{"amount": "200.00"}, {"amount": "-50.00"}],
            "1150.00",
        )
        assert balanced is True


class TestStaging:
    def test_balanced_statement_becomes_pending_draft(self, db):
        _preference(db)
        statement = golden_balanced_statement()

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is True
        assert result["item_count"] == 2
        drafts = _drafts(db)
        assert len(drafts) == 1
        draft = drafts[0]
        assert draft.status == "pending"
        assert draft.source_format == "statement"
        assert draft.source_filename == statement["source_filename"]
        assert draft.file_hash == statement["file_hash"]

    def test_pending_draft_holds_transaction_candidates(self, db):
        _preference(db)
        stage_statement(db, FAMILY_ID, USER_ID, golden_balanced_statement())

        items = _drafts(db)[0].get_parsed_items()

        assert [item["target_model"] for item in items] == [TARGET_MODEL] * 2
        assert items[0]["amount"] == "-58.40"
        assert items[0]["posting_date"] == "2026-11-03"
        assert items[0]["bank"] == "招商银行"
        assert items[0]["cost_tag"] == []
        assert items[0]["is_duplicate"] is False

    def test_staging_persists_only_filename_and_hash(self, db):
        _preference(db)
        statement = golden_balanced_statement()

        stage_statement(db, FAMILY_ID, USER_ID, statement)

        draft = _drafts(db)[0]
        assert draft.source_filename == statement["source_filename"]
        assert draft.file_hash == statement["file_hash"]
        # The staging row has no place to hold a statement body at all.
        columns = {column.name for column in draft.__table__.columns}
        assert not columns & {"content", "body", "raw_text", "file_bytes"}

    def test_unbalanced_statement_goes_to_isolation_not_pending(self, db):
        _preference(db)
        statement = golden_unbalanced_statement()

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "unbalanced"
        assert _drafts(db) == []
        reviews = db.query(StatementIsolationReview).all()
        assert len(reviews) == 1
        assert reviews[0].status == "open"
        assert reviews[0].computed_balance == Decimal("-128.40")
        assert reviews[0].closing_balance == Decimal("-100.00")

    def test_isolation_diagnostic_holds_no_statement_rows(self, db):
        _preference(db)
        stage_statement(db, FAMILY_ID, USER_ID, golden_unbalanced_statement())

        diagnostic = db.query(StatementIsolationReview).one().diagnostic

        assert "星巴克" not in diagnostic
        assert "美团" not in diagnostic
        assert "deviation" in diagnostic

    def test_statement_without_balances_cannot_stage(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["opening_balance"] = None

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert _drafts(db) == []


class TestDuplicateMarking:
    def test_existing_fingerprint_is_flagged(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        first = statement["transactions"][0]
        db.add(
            StatementTransaction(
                family_id=FAMILY_ID,
                bank=statement["bank"],
                posting_date=first["posting_date"],
                amount=first["amount"],
                counterparty=first["counterparty"],
                fingerprint=compute_fingerprint(
                    statement["bank"],
                    first["posting_date"],
                    first["amount"],
                    first["counterparty"],
                ),
            )
        )
        db.flush()

        stage_statement(db, FAMILY_ID, USER_ID, statement)

        items = _drafts(db)[0].get_parsed_items()
        assert items[0]["is_duplicate"] is True
        assert items[1]["is_duplicate"] is False

    def test_duplicate_marking_is_family_scoped(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        first = statement["transactions"][0]
        db.add(
            StatementTransaction(
                family_id=FAMILY_ID + 1,
                bank=statement["bank"],
                posting_date=first["posting_date"],
                amount=first["amount"],
                counterparty=first["counterparty"],
                fingerprint=compute_fingerprint(
                    statement["bank"],
                    first["posting_date"],
                    first["amount"],
                    first["counterparty"],
                ),
            )
        )
        db.flush()

        stage_statement(db, FAMILY_ID, USER_ID, statement)

        items = _drafts(db)[0].get_parsed_items()
        assert items[0]["is_duplicate"] is False


class TestModelPayload:
    def test_payload_is_minimal(self):
        payload = build_model_payload(
            {
                "bank": "招商银行",
                "posting_date": "2026-11-03",
                "amount": "-58.40",
                "counterparty": "星巴克咖啡",
                "currency": "CNY",
                "cost_tag": [COST_TAG_SURVIVAL],
                "notes": "account 6225 8888 1234 5678",
                "source_filename": "statement.pdf",
                "email_message_id": "<abc@example.com>",
            }
        )

        assert set(payload) == {
            "bank",
            "posting_date",
            "amount",
            "counterparty",
            "currency",
            "cost_tag_hint",
        }
        assert "6225" not in str(payload)
        assert "example.com" not in str(payload)
        assert "statement.pdf" not in str(payload)

    def test_preference_lookup_returns_row(self, db):
        created = _preference(db)

        assert get_preference(db, FAMILY_ID).id == created.id
        assert get_preference(db, FAMILY_ID + 99) is None


class TestBalanceGateInputRobustness:
    """Malformed or non-finite input must route to isolation, not crash."""

    @pytest.mark.parametrize(
        "bad_amount",
        ["not-a-number", "NaN", "Infinity", "-Infinity", None],
    )
    def test_malformed_transaction_amount_is_not_reconciled(self, bad_amount):
        balanced, computed, deviation = validate_balance(
            "0.00", [{"amount": bad_amount}], "0.00"
        )
        assert balanced is False
        assert computed is None
        assert deviation is None

    def test_malformed_balance_goes_to_isolation(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["closing_balance"] = "NaN"

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert _drafts(db) == []
        assert db.query(StatementIsolationReview).count() == 1

    def test_malformed_transaction_goes_to_isolation(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["transactions"] = [{"amount": "abc", "counterparty": "x"}]

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert _drafts(db) == []
        assert db.query(StatementIsolationReview).count() == 1
