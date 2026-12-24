"""Router tests for the consent lease endpoints."""

from __future__ import annotations

from tests.backend.conftest import child_login_two_phase

SCOPE = {"mailbox_source": ["gmail"], "data_categories": ["statements"]}
FIXTURE_TOKEN = "fixture-readonly-token"


def _agreement(client, headers):
    resp = client.get("/api/v1/consent", headers=headers)
    assert resp.status_code == 200
    return resp.json()["data"]["agreement"]


def _grant(client, headers, **overrides):
    agreement = _agreement(client, headers)
    body = {
        "agreed": True,
        "agreement_version": agreement["version"],
        "agreement_text_hash": agreement["text_hash"],
        "scope": SCOPE,
        "read_only_oauth_token": FIXTURE_TOKEN,
    }
    body.update(overrides)
    return client.post("/api/v1/consent/grant", headers=headers, json=body)


def test_consent_endpoints_require_auth(client):
    assert client.get("/api/v1/consent").status_code == 401
    assert client.post("/api/v1/consent/grant", json={}).status_code == 401
    assert client.post("/api/v1/consent/revoke").status_code == 401
    assert client.get("/api/v1/consent/audit").status_code == 401


def test_child_cannot_grant_or_revoke(client, auth_headers):
    resp = client.post(
        "/api/v1/family/children",
        headers=auth_headers,
        json={
            "display_name": "小红",
            "password": "ChildPass1",
            "username": "consentchild",
            "avatar_color": "#33AA55",
            "pin": ["🐱", "🌟", "🎈", "🐶"],
        },
    )
    assert resp.status_code == 201
    token = child_login_two_phase(
        client, "consentchild", "ChildPass1", ["🐱", "🌟", "🎈", "🐶"]
    )
    client.cookies.delete("access_token")
    child_headers = {"Authorization": f"Bearer {token}"}

    assert (
        client.post("/api/v1/consent/grant", headers=child_headers, json={}).status_code
        == 403
    )
    assert (
        client.post("/api/v1/consent/revoke", headers=child_headers).status_code == 403
    )


def test_status_before_any_consent(client, auth_headers):
    resp = client.get("/api/v1/consent", headers=auth_headers)

    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["active"] is False
    assert data["lease"] is None
    assert data["agreement"]["version"]
    assert data["agreement"]["text"]
    assert len(data["agreement"]["text_hash"]) == 64


def test_grant_returns_lease_with_string_id(client, auth_headers):
    resp = _grant(client, auth_headers)

    assert resp.status_code == 200
    lease = resp.json()["data"]
    assert isinstance(lease["id"], str)
    assert lease["status"] == "active"
    assert lease["scope"] == SCOPE
    assert lease["read_only_scope"] is True
    assert "wrapped_token" not in lease
    assert "wrapped_key_ciphertext" not in lease


def test_grant_requires_explicit_agreement(client, auth_headers):
    resp = _grant(client, auth_headers, agreed=False)

    assert resp.status_code == 400
    assert resp.json()["code"] == "CONSENT_NOT_AGREED"
    assert (
        client.get("/api/v1/consent", headers=auth_headers).json()["data"]["active"]
        is False
    )


def test_grant_rejects_stale_agreement_hash(client, auth_headers):
    resp = _grant(client, auth_headers, agreement_text_hash="0" * 64)

    assert resp.status_code == 409
    assert resp.json()["code"] == "CONSENT_AGREEMENT_MISMATCH"


def test_grant_rejects_live_token_in_this_wave(client, auth_headers):
    resp = _grant(client, auth_headers, read_only_oauth_token="ya29.real-token")

    assert resp.status_code == 503
    assert resp.json()["code"] == "CONSENT_LIVE_OAUTH_NOT_AVAILABLE"


def test_regrant_replaces_and_shreds_previous_lease(client, auth_headers):
    first = _grant(client, auth_headers).json()["data"]
    second = _grant(client, auth_headers).json()["data"]

    assert first["id"] != second["id"]
    status = client.get("/api/v1/consent", headers=auth_headers).json()["data"]
    assert status["active"] is True
    assert status["lease"]["id"] == second["id"]

    audit = client.get("/api/v1/consent/audit", headers=auth_headers).json()["data"]
    types = [item["event_type"] for item in audit["items"]]
    assert types.count("consent.granted") == 2
    assert types.count("consent.revoked") == 1


def test_revoke_marks_lease_revoked(client, auth_headers):
    from apps.backend.app.database import SessionLocal
    from packages.db.models.consent_lease import ConsentLease

    lease = _grant(client, auth_headers).json()["data"]
    db = SessionLocal()
    try:
        before = (
            db.query(ConsentLease).filter(ConsentLease.id == int(lease["id"])).first()
        )
        assert before.wrapped_token != FIXTURE_TOKEN
        assert before.wrapped_key_ciphertext is not None
    finally:
        db.close()

    resp = client.post("/api/v1/consent/revoke", headers=auth_headers)

    assert resp.status_code == 200
    revoked = resp.json()["data"]
    assert revoked["id"] == lease["id"]
    assert revoked["status"] == "revoked"
    assert revoked["revoked_at"] is not None

    db = SessionLocal()
    try:
        after = (
            db.query(ConsentLease).filter(ConsentLease.id == int(lease["id"])).first()
        )
        assert after.wrapped_key_ciphertext is None
        assert after.wrapped_token == before.wrapped_token
    finally:
        db.close()
    assert (
        client.get("/api/v1/consent", headers=auth_headers).json()["data"]["active"]
        is False
    )

    audit = client.get("/api/v1/consent/audit", headers=auth_headers).json()["data"]
    assert audit["items"][-1]["event_type"] == "consent.revoked"


def test_revoke_without_lease_is_rejected(client, auth_headers):
    resp = client.post("/api/v1/consent/revoke", headers=auth_headers)

    assert resp.status_code == 403
    assert resp.json()["code"] == "CONSENT_REQUIRED"


def test_consent_root_has_no_redirect(client, auth_headers):
    resp = client.get("/api/v1/consent", headers=auth_headers, follow_redirects=False)

    assert resp.status_code == 200
    assert "location" not in {k.lower() for k in resp.headers}


def test_audit_is_family_isolated(client, auth_headers, second_user_headers):
    _grant(client, auth_headers)

    other = client.get("/api/v1/consent/audit", headers=second_user_headers)

    assert other.status_code == 200
    assert other.json()["data"]["items"] == []


def test_grant_rejects_naive_expires_at(client, auth_headers):
    agreement = _agreement(client, auth_headers)
    body = {
        "agreed": True,
        "agreement_version": agreement["version"],
        "agreement_text_hash": agreement["text_hash"],
        "scope": SCOPE,
        "read_only_oauth_token": FIXTURE_TOKEN,
        "expires_at": "2027-01-01T00:00:00",
    }
    resp = client.post("/api/v1/consent/grant", headers=auth_headers, json=body)

    assert resp.status_code == 422
    assert resp.json()["code"] == "VALIDATION_ERROR"


def test_revoke_after_expiry_keeps_expired_status(client, auth_headers):
    from datetime import UTC, datetime, timedelta

    from apps.backend.app.database import SessionLocal
    from packages.db.models.consent_lease import ConsentLease

    lease = _grant(client, auth_headers).json()["data"]
    expired_at = datetime.now(UTC) - timedelta(days=1)

    db = SessionLocal()
    try:
        row = db.query(ConsentLease).filter(ConsentLease.id == int(lease["id"])).first()
        row.expires_at = expired_at
        row.status = "expired"
        row.wrapped_key_ciphertext = None
        db.commit()
    finally:
        db.close()

    resp = client.post("/api/v1/consent/revoke", headers=auth_headers)

    assert resp.status_code == 403
    assert resp.json()["code"] == "CONSENT_REQUIRED"
    status = client.get("/api/v1/consent", headers=auth_headers).json()["data"]
    assert status["lease"]["status"] == "expired"


def test_grant_rejects_past_expires_at_as_400(client, auth_headers):
    from datetime import UTC, datetime, timedelta

    expires_at = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    resp = _grant(client, auth_headers, expires_at=expires_at)

    assert resp.status_code == 400
    assert resp.json()["code"] == "CONSENT_SCOPE_INVALID"


def test_grant_rejects_malformed_scope(client, auth_headers):
    resp = _grant(client, auth_headers, scope={"mailbox_source": "gmail"})

    assert resp.status_code == 422
    assert resp.json()["code"] == "VALIDATION_ERROR"


def test_audit_requires_owner(client, auth_headers):
    """A non-owner adult in the same family cannot read the consent audit."""
    from apps.backend.app.database import SessionLocal
    from apps.backend.app.models.user import User
    from apps.backend.app.services.auth import hash_password

    db = SessionLocal()
    try:
        user = db.query(User).filter_by(username="testuser").first()
        db.add(
            User(
                username="secondadult",
                display_name="Second Adult",
                password_hash=hash_password("AdultPass123"),
                family_id=user.family_id,
                role="adult",
                is_active=True,
            )
        )
        db.commit()
    finally:
        db.close()

    login = client.post(
        "/api/v1/auth/login",
        json={"username": "secondadult", "password": "AdultPass123"},
    )
    assert login.status_code == 200
    token = login.json()["data"]["access_token"]
    client.cookies.delete("access_token")
    other_headers = {"Authorization": f"Bearer {token}"}

    _grant(client, auth_headers)
    resp = client.get("/api/v1/consent/audit", headers=other_headers)

    assert resp.status_code == 403


def test_grant_reports_kek_failure_as_503(client, auth_headers, monkeypatch):
    from packages.domain.consent import crypto as consent_crypto

    monkeypatch.setattr(consent_crypto.settings, "CONSENT_KEK", "not-a-fernet-key")

    # A malformed KEK must surface as a safe 503, never echo the key.
    resp = _grant(client, auth_headers)

    assert resp.status_code == 503
    assert resp.json()["code"] == "CONSENT_ENCRYPTION_KEY_NOT_CONFIGURED"
    assert "not-a-fernet-key" not in resp.text
