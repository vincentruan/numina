"""Statement import orchestration: consent gate, balance gate, staging."""

import json
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
    CURRENT_CONSENT_VERSION,
    build_cost_tag_items,
)
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.statement_import import (
    StatementImportPreference,
    StatementIsolationReview,
)
from apps.backend.app.models.statement_transaction import StatementTransaction
from apps.backend.app.services.bank_statement.interpreter import (
    ParsedStatement,
    ParsedTransaction,
    StatementBalance,
    StatementSource,
)
from apps.backend.app.services.statement_fingerprint import compute_fingerprint
from apps.backend.app.services.statement_fixtures import (
    golden_balanced_statement,
    golden_unbalanced_statement,
)
from apps.backend.app.services.statement_import import (
    TARGET_MODEL,
    StageOutcome,
    collect_and_stage,
    commit_stage_result,
    get_preference,
    is_active,
    minimize_transaction_for_model,
    stage_statement,
    statement_from_parsed,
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


def _lease(db, **overrides):
    """Grant an active consent lease covering statement processing."""
    from packages.domain.consent.agreement import (
        CURRENT_AGREEMENT_VERSION,
        current_agreement_hash,
    )
    from packages.domain.consent.service import grant_lease

    values = {
        "family_id": FAMILY_ID,
        "user_id": USER_ID,
        "agreement_version": CURRENT_AGREEMENT_VERSION,
        "agreement_text_hash": current_agreement_hash(),
        "scope": {"mailbox_source": ["gmail"], "data_categories": ["statements"]},
        "read_only_oauth_token": "fixture-readonly-token",
    }
    values.update(overrides)
    return grant_lease(db, **values)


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
        result = validate_balance(
            statement["opening_balance"],
            statement["transactions"],
            statement["closing_balance"],
        )

        assert result.balanced is True
        assert result.computed == Decimal("-128.40")
        assert result.deviation == Decimal("0.00")

    def test_unreconciled_statement_fails_with_deviation(self):
        statement = golden_unbalanced_statement()
        result = validate_balance(
            statement["opening_balance"],
            statement["transactions"],
            statement["closing_balance"],
        )

        assert result.balanced is False
        assert result.computed == Decimal("-128.40")
        assert result.deviation == Decimal("-28.40")

    def test_sub_cent_deviations_are_exact(self):
        """KTD3: exact Decimal comparison with no cent rounding or tolerance."""
        result = validate_balance("0.001", [{"amount": "-0.001"}], "0.00")
        assert result.balanced is True
        assert result.deviation == Decimal("0.000")

        # A real sub-cent mismatch must never slip through the balance gate.
        result = validate_balance("0.001", [{"amount": "0.000"}], "0.00")
        assert result.balanced is False
        assert result.deviation == Decimal("0.001")

        result = validate_balance("0.00", [{"amount": "-0.001"}], "0.00")
        assert result.balanced is False
        assert result.deviation == Decimal("-0.001")

    def test_income_and_expense_net_out(self):
        result = validate_balance(
            "1000.00",
            [{"amount": "200.00"}, {"amount": "-50.00"}],
            "1150.00",
        )
        assert result.balanced is True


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
        payload = minimize_transaction_for_model(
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
        result = validate_balance("0.00", [{"amount": bad_amount}], "0.00")
        assert result.balanced is False
        assert result.computed is None
        assert result.deviation is None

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

    @pytest.mark.parametrize("huge", ["1e30", "1e50", "-1e50", "1e1000000"])
    def test_extreme_exponent_routes_to_isolation_not_crash(self, db, huge):
        """Exponents beyond the decimal context must not raise InvalidOperation."""
        result = validate_balance(huge, [{"amount": huge}], "0")
        assert result.balanced is False
        assert result.computed is None

        _preference(db)
        statement = golden_balanced_statement()
        statement["opening_balance"] = huge
        staged = stage_statement(db, FAMILY_ID, USER_ID, statement)
        assert staged["staged"] is False
        assert _drafts(db) == []


class TestDestroyStatementFile:
    """R13/R14: a collected statement file never outlives its run."""

    def test_temp_file_is_removed_after_staging(self, db, tmp_path, monkeypatch):
        _preference(db)
        _lease(db)
        path = tmp_path / "statement.pdf"
        path.write_bytes(b"statement body")
        statement = golden_balanced_statement()
        statement["local_path"] = str(path)
        monkeypatch.setattr(
            "apps.backend.app.services.statement_import.collect_statement",
            lambda: statement,
        )

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is True
        assert not path.exists()

    def test_temp_file_is_removed_even_when_staging_fails(
        self, db, tmp_path, monkeypatch
    ):
        _preference(db)
        _lease(db)
        path = tmp_path / "statement.pdf"
        path.write_bytes(b"statement body")
        statement = golden_balanced_statement()
        statement["local_path"] = str(path)
        monkeypatch.setattr(
            "apps.backend.app.services.statement_import.collect_statement",
            lambda: statement,
        )

        # Fail after collection, inside staging: the balance gate is the
        # first thing stage_statement runs.
        def _explode(*_args, **_kwargs):
            raise RuntimeError("staging failed")

        monkeypatch.setattr(
            "apps.backend.app.services.statement_import.validate_balance", _explode
        )

        with pytest.raises(RuntimeError):
            collect_and_stage(db, FAMILY_ID, USER_ID)

        assert not path.exists()

    def test_failed_destroy_is_not_silently_ignored(self, db, tmp_path, monkeypatch):
        _preference(db)
        _lease(db)
        statement = golden_balanced_statement()
        statement["local_path"] = str(tmp_path / "statement.pdf")
        monkeypatch.setattr(
            "apps.backend.app.services.statement_import.collect_statement",
            lambda: statement,
        )

        def _refuse(self, missing_ok=False):
            raise OSError("device busy")

        monkeypatch.setattr(type(tmp_path / "x"), "unlink", _refuse)

        with pytest.raises(OSError):
            collect_and_stage(db, FAMILY_ID, USER_ID)


class TestCommitStageResult:
    """The scheduler hands back a session; staging must not lose its rows."""

    def test_commits_a_staged_draft(self, db):
        _preference(db)
        _lease(db)
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        outcome = commit_stage_result(db, result)

        assert outcome.staged is True
        assert outcome.reason == "balanced"
        assert outcome.draft_id == result["draft_id"]

    def test_commits_an_isolation_review(self, db):
        _preference(db)
        _lease(db)
        statement = golden_unbalanced_statement()
        from unittest.mock import patch

        with patch(
            "apps.backend.app.services.statement_import.collect_statement",
            return_value=statement,
        ):
            result = collect_and_stage(db, FAMILY_ID, USER_ID)

        outcome = commit_stage_result(db, result)

        assert outcome.staged is False
        assert outcome.isolation_review_id is not None
        assert outcome.has_persisted_row is True

    def test_not_enabled_stage_reports_no_persisted_row(self, db):
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        outcome = StageOutcome.from_result(result)

        assert outcome.has_persisted_row is False


class TestBalanceInvariantExtension:
    def test_credit_and_debit_totals_are_derived_from_signed_rows(self):
        result = validate_balance(
            "100.00",
            [{"amount": "50.00"}, {"amount": "-20.00"}],
            "130.00",
        )

        assert result.balanced is True
        assert result.credit_total == Decimal("50.00")
        assert result.debit_total == Decimal("20.00")
        assert result.reason == "balanced"

    def test_declared_totals_matching_rows_are_balanced(self):
        result = validate_balance(
            "100.00",
            [{"amount": "50.00"}, {"amount": "-20.00"}],
            "130.00",
            credit_total="50.00",
            debit_total="20.00",
        )

        assert result.balanced is True

    def test_declared_totals_mismatch_is_not_balanced(self):
        result = validate_balance(
            "100.00",
            [{"amount": "50.00"}, {"amount": "-20.00"}],
            "130.00",
            credit_total="60.00",
            debit_total="20.00",
        )

        assert result.balanced is False
        assert result.reason == "totals_mismatch"

    def test_missing_balance_reports_reason(self):
        result = validate_balance(None, [{"amount": "1.00"}], "1.00")

        assert result.balanced is False
        assert result.reason == "missing_balance"

    def test_malformed_balance_reports_reason(self):
        result = validate_balance("not-a-number", [], "0")

        assert result.balanced is False
        assert result.reason == "malformed"

    def test_totals_mismatch_goes_to_isolation_with_reason(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["credit_total"] = Decimal("999.00")

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "totals_mismatch"
        assert _drafts(db) == []
        review = db.query(StatementIsolationReview).one()
        assert json.loads(review.diagnostic)["reason"] == "totals_mismatch"

    def test_missing_balance_records_reason(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["opening_balance"] = None

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "missing_balance"
        assert _drafts(db) == []
        diagnostic = json.loads(db.query(StatementIsolationReview).one().diagnostic)
        assert diagnostic["reason"] == "missing_balance"

    def test_foreign_currency_rows_are_isolated_not_converted(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["currency"] = "CNY"
        statement["transactions"] = [
            dict(tx, currency="USD") for tx in statement["transactions"]
        ]

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "foreign_currency"
        assert _drafts(db) == []
        diagnostic = json.loads(db.query(StatementIsolationReview).one().diagnostic)
        assert diagnostic["reason"] == "foreign_currency"
        assert diagnostic["currency"] == "CNY"

    def test_foreign_currency_statement_balanced_in_its_own_currency(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["currency"] = "USD"
        statement["transactions"] = [
            dict(tx, currency="USD") for tx in statement["transactions"]
        ]

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is True
        assert len(_drafts(db)) == 1

    def test_statement_from_parsed_maps_adapter_output(self, db):
        _preference(db)
        parsed = ParsedStatement(
            source=StatementSource(
                bank_id="sample_bank",
                content_formats=("csv",),
                magic_signal="csv",
                row_count=1,
            ),
            transactions=(
                ParsedTransaction(
                    date=date(2026, 1, 2),
                    amount=Decimal("-12.50"),
                    counterparty="Coffee Shop",
                ),
            ),
            balance=StatementBalance(
                opening_balance=Decimal("100.00"),
                closing_balance=Decimal("87.50"),
            ),
        )
        statement = statement_from_parsed(
            parsed,
            source_filename="sample.csv",
            file_hash="a" * 64,
            bank="sample_bank",
            currency="CNY",
        )

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is True
        item = _drafts(db)[0].get_parsed_items()[0]
        assert item["posting_date"] == "2026-01-02"
        assert item["amount"] == "-12.50"
        assert item["bank"] == "sample_bank"


class TestReviewFixes:
    def test_extreme_exponent_overflow_is_isolated_not_raised(self, db):
        result = validate_balance("0", [{"amount": "1e1000000"}], "0")

        assert result.balanced is False
        assert result.reason == "malformed"

        _preference(db)
        statement = golden_balanced_statement()
        statement["transactions"] = [{"amount": "1e1000000", "counterparty": "X"}]
        staged = stage_statement(db, FAMILY_ID, USER_ID, statement)
        assert staged["staged"] is False
        assert staged["reason"] == "malformed"

    def test_statement_currency_used_for_candidates_without_row_currency(self, db):
        _preference(db)
        statement = golden_balanced_statement()
        statement["currency"] = "USD"
        statement["transactions"] = [
            {k: v for k, v in tx.items() if k != "currency"}
            for tx in statement["transactions"]
        ]

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is True
        items = _drafts(db)[0].get_parsed_items()
        assert {item["currency"] for item in items} == {"USD"}

    def test_statement_from_parsed_keeps_per_row_currency(self, db):
        parsed = ParsedStatement(
            source=StatementSource(
                bank_id="sample_bank",
                content_formats=("csv",),
                magic_signal="csv",
                row_count=1,
            ),
            transactions=(
                ParsedTransaction(
                    date=date(2026, 1, 2),
                    amount=Decimal("-12.50"),
                    counterparty="Coffee Shop",
                    currency="USD",
                ),
            ),
            balance=StatementBalance(
                opening_balance=Decimal("100.00"),
                closing_balance=Decimal("87.50"),
            ),
        )
        statement = statement_from_parsed(
            parsed,
            source_filename="sample.csv",
            file_hash="a" * 64,
            bank="sample_bank",
            currency="CNY",
        )

        _preference(db)
        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "foreign_currency"

    def test_mixed_row_currencies_without_statement_currency_report_no_currency(
        self, db
    ):
        _preference(db)
        statement = golden_balanced_statement()
        statement["transactions"] = [
            dict(statement["transactions"][0], currency="CNY"),
            dict(statement["transactions"][1], currency="USD"),
        ]

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "foreign_currency"
        diagnostic = json.loads(db.query(StatementIsolationReview).one().diagnostic)
        assert diagnostic["currency"] is None

    def test_adapter_fixture_maps_through_statement_from_parsed(self, db):
        from pathlib import Path as _Path

        from apps.backend.app.services.bank_statement.gate import PrivacyGate
        from apps.backend.app.services.bank_statement.interpreter import interpret
        from apps.backend.app.services.bank_statement.registry import (
            default_registry_dir,
            load_registry,
        )

        fixtures = (
            _Path(__file__).parent / "fixtures" / "bank_statements"
        )
        config = {
            item.bank_id: item for item in load_registry(default_registry_dir())
        }["sample_bank"]
        parsed = interpret(
            (fixtures / "sample_bank.csv").read_bytes(),
            config,
            gate=PrivacyGate.enable(consent_granted=True),
        )
        statement = statement_from_parsed(
            parsed,
            source_filename="sample_bank.csv",
            file_hash="b" * 64,
            bank=config.bank_id,
            currency="CNY",
        )

        _preference(db)
        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is True
        assert result["item_count"] == 3
class TestCostTagDimension:
    def _statement_with_cost_tags(self):
        statement = golden_balanced_statement()
        statement["transactions"][0]["cost_tag"] = [
            {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
            {"tag": COST_TAG_WASTE, "priority": 2, "confidence": 0.6},
        ]
        statement["transactions"][0]["cost_tag_scores"] = {
            COST_TAG_SURVIVAL: 0.9,
            COST_TAG_INVESTMENT: 0.1,
            COST_TAG_WASTE: 0.6,
        }
        return statement

    def test_stage_carries_structured_dimension_and_scores(self, db):
        _preference(db)
        result = stage_statement(
            db, FAMILY_ID, USER_ID, self._statement_with_cost_tags()
        )

        assert result["staged"] is True
        items = _drafts(db)[0].get_parsed_items()
        assert items[0]["cost_tag"] == [
            {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
            {"tag": COST_TAG_WASTE, "priority": 2, "confidence": 0.6},
        ]
        assert items[0]["cost_tag_scores"] == {
            COST_TAG_SURVIVAL: 0.9,
            COST_TAG_INVESTMENT: 0.1,
            COST_TAG_WASTE: 0.6,
        }

    def test_classifier_output_maps_validates_and_stages(self, db):
        _preference(db)
        items = build_cost_tag_items([("生存", 0.9), ("浪费", 0.6)])
        statement = golden_balanced_statement()
        statement["transactions"][0]["cost_tag"] = items
        statement["transactions"][0]["cost_tag_scores"] = {
            COST_TAG_SURVIVAL: 0.9,
            COST_TAG_INVESTMENT: 0.1,
            COST_TAG_WASTE: 0.6,
        }

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is True
        stored = _drafts(db)[0].get_parsed_items()[0]
        assert stored["cost_tag"] == items
        assert [entry["tag"] for entry in stored["cost_tag"]] == [
            COST_TAG_SURVIVAL,
            COST_TAG_WASTE,
        ]

    def test_stage_without_scores_for_selected_tags_goes_to_isolation(self, db):
        _preference(db)
        statement = self._statement_with_cost_tags()
        del statement["transactions"][0]["cost_tag_scores"]

        result = stage_statement(db, FAMILY_ID, USER_ID, statement)

        assert result["staged"] is False
        assert result["reason"] == "malformed"
        assert _drafts(db) == []


class TestCostTagModelPayload:
    def test_hint_is_projected_to_short_tokens_only(self):
        payload = minimize_transaction_for_model(
            {
                "bank": "招商银行",
                "posting_date": "2026-11-03",
                "amount": "-58.40",
                "counterparty": "星巴克咖啡",
                "currency": "CNY",
                "cost_tag": [
                    {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
                ],
                "cost_tag_scores": {
                    COST_TAG_SURVIVAL: 0.9,
                    COST_TAG_INVESTMENT: 0.1,
                    COST_TAG_WASTE: 0.6,
                },
            }
        )

        assert payload["cost_tag_hint"] == ["生存"]
        assert COST_TAG_SURVIVAL not in str(payload)
        assert "priority" not in payload
        assert "confidence" not in payload
        assert "cost_tag_scores" not in payload

    def test_legacy_string_tags_also_project(self):
        payload = minimize_transaction_for_model(
            {"cost_tag": [COST_TAG_WASTE, COST_TAG_SURVIVAL]}
        )

        assert payload["cost_tag_hint"] == ["生存", "浪费"]
        assert COST_TAG_WASTE not in str(payload)
