"""Scheduling of the statement-import skill: allowlist, dispatch, consent gate."""

from datetime import UTC, datetime
from unittest.mock import patch

import bcrypt
import pytest

from apps.backend.app.constants.statement_tags import CURRENT_CONSENT_VERSION
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.family import Family
from apps.backend.app.models.statement_import import StatementImportPreference
from apps.backend.app.models.user import User
from packages.db.models.scheduled_task import ScheduledTask
from packages.security.service_auth.agent_jwt import create_system_token

EXECUTE = "/api/v1/internal/ai/scheduled-tasks/execute"
TASKS = "/api/v1/ai/scheduled-tasks"

FAMILY_ID = 8_100_001
OWNER_ID = 8_100_002


def _system_headers() -> dict:
    return {"Authorization": f"Bearer {create_system_token()}"}


def _body(resp):
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


@pytest.fixture()
def family_and_owner(db):
    db.add(
        Family(
            id=FAMILY_ID, name="Statement Family", created_by=OWNER_ID, ai_enabled=True
        )
    )
    db.flush()
    db.add(
        User(
            id=OWNER_ID,
            family_id=FAMILY_ID,
            username="stmt-owner",
            display_name="Owner",
            password_hash=bcrypt.hashpw(b"pass", bcrypt.gensalt(rounds=4)).decode(),
            role="owner",
        )
    )
    db.flush()
    db.commit()
    return db.query(Family).filter(Family.id == FAMILY_ID).one()


@pytest.fixture()
def statement_task(db, family_and_owner):
    task = ScheduledTask(
        family_id=FAMILY_ID,
        skill_id="statement-import",
        cron_expression="0 9 * * *",
        is_enabled=True,
        next_run_at=datetime.now(UTC),
        status="idle",
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


def _grant_consent(db, **overrides):
    values = {
        "family_id": FAMILY_ID,
        "enabled": True,
        "consent_version": CURRENT_CONSENT_VERSION,
        "consented_at": datetime.now(UTC),
        "consented_by": OWNER_ID,
        "revoked_at": None,
    }
    values.update(overrides)
    db.add(StatementImportPreference(**values))
    _grant_lease(db)
    db.commit()


def _grant_lease(db):
    from packages.domain.consent.agreement import (
        CURRENT_AGREEMENT_VERSION,
        current_agreement_hash,
    )
    from packages.domain.consent.service import grant_lease

    return grant_lease(
        db,
        family_id=FAMILY_ID,
        user_id=OWNER_ID,
        agreement_version=CURRENT_AGREEMENT_VERSION,
        agreement_text_hash=current_agreement_hash(),
        scope={"mailbox_source": ["gmail"], "data_categories": ["statements"]},
        read_only_oauth_token="fixture-readonly-token",
    )


def _family_drafts(db):
    return db.query(DraftImport).filter(DraftImport.family_id == FAMILY_ID).all()


class TestSchedulableAllowlist:
    def test_owner_can_create_statement_import_task(self, client, auth_headers):
        response = client.post(
            TASKS,
            headers=auth_headers,
            json={"skill_id": "statement-import", "cron_expression": "0 9 * * *"},
        )

        assert response.status_code == 201
        assert _body(response)["skill_id"] == "statement-import"

    def test_unknown_skill_still_rejected(self, client, auth_headers):
        response = client.post(
            TASKS,
            headers=auth_headers,
            json={"skill_id": "not-a-skill", "cron_expression": "0 9 * * *"},
        )

        assert response.status_code == 400


class TestExecuteStatementImport:
    def test_consented_family_stages_pending_draft(self, client, db, statement_task):
        _grant_consent(db)

        response = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
        )

        assert response.status_code == 200
        data = _body(response)
        assert data["skill_id"] == "statement-import"
        assert data["triggered"] == 1
        drafts = _family_drafts(db)
        assert len(drafts) == 1
        assert drafts[0].status == "pending"
        assert drafts[0].source_format == "statement"

    def test_family_without_consent_stages_nothing(self, client, db, statement_task):
        response = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
        )

        assert response.status_code == 200
        assert _body(response)["triggered"] == 0
        assert _family_drafts(db) == []

    def test_revoked_consent_stages_nothing(self, client, db, statement_task):
        _grant_consent(db, revoked_at=datetime.now(UTC))

        response = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
        )

        assert response.status_code == 200
        assert _body(response)["triggered"] == 0
        assert _family_drafts(db) == []

    def test_ai_disabled_family_still_rejected(self, client, db, statement_task):
        _grant_consent(db)
        family = db.query(Family).filter(Family.id == FAMILY_ID).one()
        family.ai_enabled = False
        db.commit()

        response = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
        )

        assert response.status_code == 403
        assert _family_drafts(db) == []


class TestStatementImportSchedulerRegressions:
    """Regression coverage for findings fixed after the review round."""

    def test_unbalanced_statement_reaches_isolation_queue_via_scheduler(
        self, client, db, statement_task
    ):
        """A scheduled run that finds an unbalanced statement must persist the
        isolation review instead of rolling it back when the session closes."""
        from apps.backend.app.models.statement_import import StatementIsolationReview
        from apps.backend.app.services.statement_fixtures import (
            golden_unbalanced_statement,
        )

        _grant_consent(db)
        with patch(
            "apps.backend.app.services.statement_import.collect_statement",
            return_value=golden_unbalanced_statement(),
        ):
            response = client.post(
                EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
            )

        assert response.status_code == 200
        assert _body(response)["triggered"] == 0
        review = (
            db.query(StatementIsolationReview)
            .filter(StatementIsolationReview.family_id == FAMILY_ID)
            .one()
        )
        assert review.status == "open"
        assert review.closing_balance is not None
        assert _family_drafts(db) == []

    def test_repeated_scheduler_runs_do_not_suppress_candidates(
        self, client, db, statement_task
    ):
        """Each run stages candidates with fingerprint so duplicates can be flagged."""
        from unittest.mock import patch as _patch

        from apps.backend.app.services.statement_fixtures import (
            golden_balanced_statement,
        )

        _grant_consent(db)
        first = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
        )
        # A different file (distinct SHA-256) carrying the same transactions:
        # passes the hash-only ledger dedup, then flags fingerprints as duplicates.
        variant = golden_balanced_statement()
        variant["attachment_bytes"] = variant["attachment_bytes"] + b"\n"
        with _patch(
            "apps.backend.app.services.statement_import.collect_statement",
            return_value=variant,
        ):
            second = client.post(
                EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
            )

        assert _body(first)["triggered"] == 1
        assert _body(second)["triggered"] == 1
        drafts = _family_drafts(db)
        assert len(drafts) == 2
        first_fps = {i["fingerprint"] for i in drafts[0].get_parsed_items()}
        second_fps = {i["fingerprint"] for i in drafts[1].get_parsed_items()}
        assert first_fps == second_fps
        assert all("fingerprint" in i for i in drafts[1].get_parsed_items())

    def test_confirmed_transactions_flag_the_next_run_as_duplicate(
        self, client, db, statement_task
    ):
        """AE3/F2: a re-collected statement flags candidates already in the ledger."""
        _grant_consent(db)
        first = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
        )
        assert _body(first)["triggered"] == 1
        first_draft = _family_drafts(db)[0]

        owner_token = _body(
            client.post(
                "/api/v1/auth/login",
                json={"username": "stmt-owner", "password": "pass"},
            )
        )["access_token"]
        confirm = client.post(
            "/api/v1/import/confirm",
            headers={"Authorization": f"Bearer {owner_token}"},
            json={
                "draft_id": str(first_draft.id),
                "items": first_draft.get_parsed_items(),
            },
        )
        assert confirm.status_code == 200
        assert _body(confirm)["created"] == 2

        from unittest.mock import patch as _patch

        from apps.backend.app.services.statement_fixtures import (
            golden_balanced_statement,
        )

        variant = golden_balanced_statement()
        variant["attachment_bytes"] = variant["attachment_bytes"] + b"\n"
        with _patch(
            "apps.backend.app.services.statement_import.collect_statement",
            return_value=variant,
        ):
            second = client.post(
                EXECUTE, headers=_system_headers(), json={"task_id": statement_task.id}
            )

        assert _body(second)["triggered"] == 1
        drafts = _family_drafts(db)
        assert len(drafts) == 2
        second_items = next(
            d.get_parsed_items() for d in drafts if d.id != first_draft.id
        )
        assert [item["is_duplicate"] for item in second_items] == [True, True]
