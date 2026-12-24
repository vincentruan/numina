"""Owner opt-in and consent-version gate for statement import."""

from datetime import UTC, datetime

import bcrypt

from apps.backend.app.constants.statement_tags import CURRENT_CONSENT_VERSION
from apps.backend.app.models.family import Family
from apps.backend.app.models.user import User
from apps.backend.app.services.statement_import import get_preference, is_active
from packages.db.models.scheduled_task import ScheduledTask
from packages.security.service_auth.agent_jwt import create_system_token

PREFERENCE = "/api/v1/import/preference"
EXECUTE = "/api/v1/internal/ai/scheduled-tasks/execute"


def _body(resp):
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


def _me(client, headers):
    return _body(client.get("/api/v1/auth/me", headers=headers))


def _system_headers():
    return {"Authorization": f"Bearer {create_system_token()}"}


def _member_headers(client, auth_headers, db):
    me = _me(client, auth_headers)
    member = User(
        family_id=int(me["family_id"]),
        username="pref_member",
        display_name="成员",
        password_hash=bcrypt.hashpw(
            b"MemberPass123", bcrypt.gensalt(rounds=4)
        ).decode(),
        role="member",
    )
    db.add(member)
    db.flush()
    token = _body(
        client.post(
            "/api/v1/auth/login",
            json={"username": "pref_member", "password": "MemberPass123"},
        )
    )
    return {"Authorization": f"Bearer {token['access_token']}"}


class TestPreferenceEndpoints:
    def test_default_is_disabled(self, client, auth_headers):
        resp = client.get(PREFERENCE, headers=auth_headers)

        assert resp.status_code == 200
        assert _body(resp)["enabled"] is False

    def test_owner_can_enable_with_current_consent_version(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)

        resp = client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )

        assert resp.status_code == 200
        data = _body(resp)
        assert data["enabled"] is True
        assert data["consent_version"] == CURRENT_CONSENT_VERSION
        assert data["consented_at"] is not None
        assert data["consented_by_id"] == str(me["id"])
        assert data["revoked_at"] is None

    def test_enable_with_wrong_version_is_rejected(self, client, auth_headers):
        resp = client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": "obsolete"},
        )

        assert resp.status_code == 422
        assert _body(client.get(PREFERENCE, headers=auth_headers))["enabled"] is False

    def test_revoke_stops_collection(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )

        resp = client.put(PREFERENCE, headers=auth_headers, json={"enabled": False})

        assert resp.status_code == 200
        data = _body(resp)
        assert data["enabled"] is False
        assert data["revoked_at"] is not None
        assert is_active(get_preference(db, me["family_id"])) is False

    def test_non_owner_cannot_change_preference(self, client, auth_headers, db):
        member = _member_headers(client, auth_headers, db)

        resp = client.put(
            PREFERENCE,
            headers=member,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )

        assert resp.status_code == 403
        assert _body(client.get(PREFERENCE, headers=auth_headers))["enabled"] is False

    def test_enabled_preference_allows_scheduled_collection(
        self, client, auth_headers, db
    ):
        from packages.domain.consent.agreement import (
            CURRENT_AGREEMENT_VERSION,
            current_agreement_hash,
        )
        from packages.domain.consent.service import grant_lease

        me = _me(client, auth_headers)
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
            scope={
                "mailbox_source": ["gmail"],
                "data_categories": ["statements"],
            },
            read_only_oauth_token="fixture-readonly-token",
        )
        db.commit()
        # The internal execute endpoint keeps the existing AI-master-switch gate.
        family = db.query(Family).filter(Family.id == int(me["family_id"])).one()
        family.ai_enabled = True
        task = ScheduledTask(
            family_id=me["family_id"],
            skill_id="statement-import",
            cron_expression="0 9 * * *",
            is_enabled=True,
            next_run_at=datetime.now(UTC),
            status="idle",
        )
        db.add(task)
        db.commit()
        db.refresh(task)

        resp = client.post(
            EXECUTE, headers=_system_headers(), json={"task_id": task.id}
        )

        assert resp.status_code == 200
        assert _body(resp)["triggered"] == 1


class TestPreferenceRegressions:
    """Regression coverage for preference-endpoint findings fixed after review."""

    def test_consented_by_is_serialized_as_string(self, client, auth_headers):
        import json as _json

        me = _me(client, auth_headers)
        resp = client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": CURRENT_CONSENT_VERSION},
        )

        data = _body(resp)
        assert isinstance(data["consented_by_id"], str)
        assert data["consented_by_id"] == str(me["id"])
        raw = _json.loads(resp.text)
        payload = raw.get("data", raw)
        assert isinstance(payload["consented_by_id"], str)

    def test_stale_consent_version_returns_localized_message(
        self, client, auth_headers
    ):
        resp = client.put(
            PREFERENCE,
            headers=auth_headers,
            json={"enabled": True, "consent_version": "obsolete"},
        )

        assert resp.status_code == 422
        body = resp.json()
        assert body["code"] == "STATEMENT_CONSENT_VERSION_INVALID"
        assert "隐私协议" in body["message"]
        en = client.put(
            PREFERENCE,
            headers={**auth_headers, "Accept-Language": "en-US"},
            json={"enabled": True, "consent_version": "obsolete"},
        )
        assert en.status_code == 422
        assert "privacy agreement" in en.json()["message"].lower()
        assert "隐私" not in en.text
