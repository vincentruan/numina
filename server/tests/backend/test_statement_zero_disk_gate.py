"""Consent-lease gate + periodic task toggle for zero-disk statement import."""

from datetime import UTC, datetime, timedelta

from apps.backend.app.constants.statement_tags import CURRENT_CONSENT_VERSION
from apps.backend.app.models.statement_import import StatementImportPreference
from apps.backend.app.services.scheduled_task import ensure_statement_import_task
from apps.backend.app.services.statement_import import collect_and_stage
from packages.db.models.scheduled_task import ScheduledTask
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.service import grant_lease, revoke_lease

FAMILY_ID = 9_100_001
USER_ID = 9_100_002
PREFERENCE = "/api/v1/import/preference"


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


def _lease(db, scope=None):
    return grant_lease(
        db,
        family_id=FAMILY_ID,
        user_id=USER_ID,
        agreement_version=CURRENT_AGREEMENT_VERSION,
        agreement_text_hash=current_agreement_hash(),
        scope=scope or {"mailbox_source": ["gmail"], "data_categories": ["statements"]},
        read_only_oauth_token="fixture-readonly-token",
    )


def _body(resp):
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


class TestConsentLeaseGate:
    def test_preference_without_lease_is_denied(self, db):
        _preference(db)

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is False
        assert result["reason"] == "gate_denied:no_lease"

    def test_lease_without_preference_is_denied(self, db):
        _lease(db)

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result == {"staged": False, "reason": "not_enabled"}

    def test_preference_and_lease_stages(self, db):
        _preference(db)
        _lease(db)

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is True

    def test_gmail_scoped_lease_satisfies_statement_processing(self, db):
        """Only the stable data_categories dimension is requested; the
        mailbox_source ('gmail') must not be hard-coded to 'fixture'."""
        _preference(db)
        _lease(
            db, scope={"mailbox_source": ["gmail"], "data_categories": ["statements"]}
        )

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is True

    def test_lease_out_of_scope_is_denied(self, db):
        _preference(db)
        _lease(db, scope={"mailbox_source": ["gmail"], "data_categories": ["photos"]})

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is False
        assert result["reason"] == "gate_denied:out_of_scope"

    def test_revoked_lease_is_denied_and_shredded(self, db):
        _preference(db)
        lease = _lease(db)
        revoke_lease(db, lease.id)

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is False
        assert result["reason"].startswith("gate_denied:")

    def test_expired_lease_is_denied(self, db):
        _preference(db)
        lease = _lease(db)
        lease.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        db.flush()

        result = collect_and_stage(db, FAMILY_ID, USER_ID)

        assert result["staged"] is False
        assert result["reason"] == "gate_denied:expired"


class TestPeriodicTaskToggle:
    def test_enabling_creates_an_enabled_statement_task(self, db):
        task = ensure_statement_import_task(db, family_id=FAMILY_ID, enabled=True)

        assert task is not None
        assert task.skill_id == "statement-import"
        assert task.is_enabled is True
        assert task.next_run_at is not None

    def test_disabling_leaves_existing_task_disabled(self, db):
        task = ensure_statement_import_task(db, family_id=FAMILY_ID, enabled=True)
        db.flush()

        again = ensure_statement_import_task(db, family_id=FAMILY_ID, enabled=False)

        assert again.id == task.id
        assert again.is_enabled is False

    def test_custom_cron_is_preserved(self, db):
        task = ensure_statement_import_task(db, family_id=FAMILY_ID, enabled=True)
        task.cron_expression = "15 7 * * *"
        db.flush()

        again = ensure_statement_import_task(db, family_id=FAMILY_ID, enabled=True)

        assert again.id == task.id
        assert again.cron_expression == "15 7 * * *"


class TestPreferenceEndpointTaskToggle:
    def test_enable_preference_enables_periodic_task(self, client, auth_headers, db):
        me = _body(client.get("/api/v1/auth/me", headers=auth_headers))

        resp = client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )

        assert resp.status_code == 200
        task = (
            db.query(ScheduledTask)
            .filter(
                ScheduledTask.family_id == int(me["family_id"]),
                ScheduledTask.skill_id == "statement-import",
            )
            .one()
        )
        assert task.is_enabled is True

    def test_disable_preference_disables_periodic_task(self, client, auth_headers, db):
        me = _body(client.get("/api/v1/auth/me", headers=auth_headers))
        client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )

        resp = client.put(PREFERENCE, headers=auth_headers, json={"enabled": False})

        assert resp.status_code == 200
        task = (
            db.query(ScheduledTask)
            .filter(
                ScheduledTask.family_id == int(me["family_id"]),
                ScheduledTask.skill_id == "statement-import",
            )
            .one()
        )
        assert task.is_enabled is False


class TestRevocationDisablesTask:
    def test_revoke_consent_disables_periodic_task(self, client, auth_headers, db):
        from packages.db.models.consent_lease import ConsentLease

        me = _body(client.get("/api/v1/auth/me", headers=auth_headers))
        client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )
        grant_lease(
            db,
            family_id=int(me["family_id"]),
            user_id=int(me["id"]),
            agreement_version=CURRENT_AGREEMENT_VERSION,
            agreement_text_hash=current_agreement_hash(),
            scope={"mailbox_source": ["gmail"], "data_categories": ["statements"]},
            read_only_oauth_token="fixture-readonly-token",
        )
        db.commit()
        assert db.query(ConsentLease).filter_by(family_id=int(me["family_id"])).one()

        resp = client.post("/api/v1/consent/revoke", headers=auth_headers)

        assert resp.status_code == 200
        task = (
            db.query(ScheduledTask)
            .filter(
                ScheduledTask.family_id == int(me["family_id"]),
                ScheduledTask.skill_id == "statement-import",
            )
            .one()
        )
        assert task.is_enabled is False
