"""Tests for the consent-lease domain service.

Covers the gate (no lease, agreement drift, expiry, scope), atomic replacement
of an active lease, the mid-run revocation recheck, credential unwrapping, the
privacy-minimal model payload, and the append-only audit contract.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from cryptography.fernet import Fernet

import packages.domain.consent.service as consent_service
from packages.core.settings import settings
from packages.db.models.consent_lease import (
    COST_TAGS,
    ConsentAuditEvent,
    ConsentLease,
)
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.crypto import ConsentCryptoError
from packages.domain.consent.service import (
    MINIMAL_MODEL_FIELDS,
    ConsentAgreementMismatch,
    ConsentNotAllowed,
    ConsentScopeError,
    build_minimal_classification_payload,
    evaluate_gate,
    expire_lapsed_leases,
    grant_lease,
    parse_scope,
    record_statement_hash,
    revalidate_gate,
    revoke_lease,
    unwrap_lease_token,
)

FAMILY_ID = 7001
USER_ID = 7002
SCOPE = {"mailbox_source": ["gmail"], "data_categories": ["statements"]}
TOKEN = "fixture-readonly-token"


def _grant(db, **overrides) -> ConsentLease:
    fields = {
        "family_id": FAMILY_ID,
        "user_id": USER_ID,
        "agreement_version": CURRENT_AGREEMENT_VERSION,
        "agreement_text_hash": current_agreement_hash(),
        "scope": SCOPE,
        "read_only_oauth_token": TOKEN,
    }
    fields.update(overrides)
    return grant_lease(db, **fields)


def test_gate_denies_without_lease(packages_db):
    result = evaluate_gate(packages_db, FAMILY_ID, SCOPE)

    assert result.allowed is False
    assert result.reason == "no_lease"


def test_gate_allows_active_lease(packages_db):
    lease = _grant(packages_db)

    result = evaluate_gate(packages_db, FAMILY_ID, SCOPE)

    assert result.allowed is True
    assert result.reason == "ok"
    assert result.lease_id == lease.id
    assert result.generation


def test_gate_denies_when_agreement_hash_drifts(packages_db, monkeypatch):
    _grant(packages_db)
    monkeypatch.setattr(consent_service, "current_agreement_hash", lambda: "f" * 64)

    result = evaluate_gate(packages_db, FAMILY_ID, SCOPE)

    assert result.allowed is False
    assert result.reason == "agreement_mismatch"


def test_reconsent_after_agreement_change_restores_gate(packages_db, monkeypatch):
    _grant(packages_db)
    monkeypatch.setattr(consent_service, "current_agreement_hash", lambda: "e" * 64)
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).allowed is False

    _grant(packages_db, agreement_text_hash="e" * 64)

    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).allowed is True


def test_gate_denies_version_and_hash_mismatch_each_independently(packages_db):
    """R4: the lease must match both the current version and its text hash."""
    lease = _grant(packages_db)

    lease.agreement_version = "v0"
    packages_db.flush()
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).reason == "agreement_mismatch"

    lease.agreement_version = CURRENT_AGREEMENT_VERSION
    lease.agreement_text_hash = "e" * 64
    packages_db.flush()
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).reason == "agreement_mismatch"


def test_agreement_text_heading_states_current_version():
    """The text hash only binds a version if the text itself names that version."""
    from packages.domain.consent.agreement import CURRENT_AGREEMENT_TEXT

    assert f"（{CURRENT_AGREEMENT_VERSION}）" in CURRENT_AGREEMENT_TEXT.splitlines()[0]


def test_gate_denies_expired_without_mutating_lease(packages_db):
    lease = _grant(packages_db)
    later = datetime.now(UTC) + timedelta(days=400)

    result = evaluate_gate(packages_db, FAMILY_ID, SCOPE, now=later)

    assert result.allowed is False
    assert result.reason == "expired"
    packages_db.refresh(lease)
    assert lease.status == "active"
    assert lease.wrapped_key_ciphertext is not None


def test_gate_denies_request_outside_granted_scope(packages_db):
    _grant(packages_db)

    result = evaluate_gate(
        packages_db,
        FAMILY_ID,
        {"mailbox_source": ["outlook"], "data_categories": ["statements"]},
    )

    assert result.allowed is False
    assert result.reason == "out_of_scope"


def test_gate_denies_when_granted_dimension_missing(packages_db):
    _grant(packages_db)

    result = evaluate_gate(
        packages_db, FAMILY_ID, {"mailbox_source": ["gmail"], "attachments": ["zip"]}
    )

    assert result.allowed is False
    assert result.reason == "out_of_scope"


def test_grant_replaces_active_lease_and_shreds_previous(packages_db):
    first = _grant(packages_db)
    first_key_ciphertext = first.wrapped_key_ciphertext
    first_token = first.wrapped_token

    second = _grant(packages_db, user_id=USER_ID + 1)

    active = (
        packages_db.query(ConsentLease)
        .filter_by(family_id=FAMILY_ID, status="active")
        .all()
    )
    assert len(active) == 1
    assert active[0].id == second.id

    packages_db.refresh(first)
    assert first.status == "revoked"
    assert first.wrapped_key_ciphertext is None
    assert first.wrapped_token == first_token
    assert second.wrapped_key_ciphertext != first_key_ciphertext


def test_grant_rejects_non_read_only_scope(packages_db):
    with pytest.raises(ConsentNotAllowed):
        _grant(packages_db, read_only_scope=False)


def test_grant_rejects_stale_agreement_hash(packages_db):
    with pytest.raises(ConsentAgreementMismatch):
        _grant(packages_db, agreement_text_hash="0" * 64)


def test_grant_requires_mailbox_scope(packages_db):
    with pytest.raises(ConsentScopeError):
        _grant(packages_db, scope={"data_categories": ["statements"]})


def test_grant_expiry_is_server_default(packages_db):
    from packages.core.settings import settings

    lease = _grant(packages_db)

    expected = datetime.now(UTC) + timedelta(days=settings.CONSENT_LEASE_DEFAULT_DAYS)
    assert abs((lease.expires_at.replace(tzinfo=UTC) - expected).total_seconds()) < 60


def test_unwrap_returns_token_for_active_lease(packages_db):
    lease = _grant(packages_db)

    assert unwrap_lease_token(packages_db, lease) == TOKEN


def test_revocation_mid_run_fails_revalidate(packages_db):
    lease = _grant(packages_db)
    gate = evaluate_gate(packages_db, FAMILY_ID, SCOPE)
    assert gate.allowed is True

    revoke_lease(packages_db, lease.id)

    assert revalidate_gate(packages_db, gate) is False
    with pytest.raises(ConsentCryptoError):
        unwrap_lease_token(packages_db, lease)


def test_expiry_sweep_shreds_and_audits(packages_db):
    lease = _grant(packages_db)
    later = datetime.now(UTC) + timedelta(days=400)

    expired = expire_lapsed_leases(packages_db, now=later)

    assert expired == 1
    packages_db.refresh(lease)
    assert lease.status == "expired"
    assert lease.wrapped_key_ciphertext is None
    events = (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.expired")
        .all()
    )
    assert len(events) == 1
    # Second sweep is a no-op and appends nothing.
    assert expire_lapsed_leases(packages_db, now=later) == 0
    assert (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.expired")
        .count()
        == 1
    )


def test_revoke_is_idempotent(packages_db):
    lease = _grant(packages_db)
    revoke_lease(packages_db, lease.id)
    revoke_lease(packages_db, lease.id)

    assert (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.revoked")
        .count()
        == 1
    )


def test_grant_appends_one_audit_row_without_secrets(packages_db):
    lease = _grant(packages_db)

    events = (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.granted")
        .all()
    )
    assert len(events) == 1
    event = events[0]
    assert event.agreement_version == CURRENT_AGREEMENT_VERSION
    assert event.agreement_text_hash == current_agreement_hash()
    assert event.scope_json
    assert event.expires_at is not None
    serialized = repr(event.__dict__)
    assert TOKEN not in serialized
    assert "wrapped-key" not in serialized


def test_minimal_payload_contains_only_whitelisted_fields(packages_db):
    payload = build_minimal_classification_payload(
        sha256_hash="a" * 64,
        amount="128.50",
        currency="CNY",
        merchant="超市",
        transaction_date="2026-11-03",
        category_hint="grocery",
        unexpected="should be dropped",
    )

    assert set(payload) == set(MINIMAL_MODEL_FIELDS)
    assert "unexpected" not in payload


def test_minimal_payload_rejects_forbidden_fields(packages_db):
    for forbidden in ("filename", "sender", "body", "attachment_bytes", "oauth_token"):
        with pytest.raises(ConsentScopeError):
            build_minimal_classification_payload(
                sha256_hash="a" * 64, **{forbidden: "leak"}
            )


def test_record_statement_hash_accepts_verbatim_tags(packages_db):
    lease = _grant(packages_db)

    for tag in COST_TAGS:
        record = record_statement_hash(
            packages_db,
            family_id=FAMILY_ID,
            lease_id=lease.id,
            source_filename="statement.pdf",
            file_hash_sha256="b" * 64,
            cost_tag=tag,
        )
        assert record.cost_tag == tag


def test_record_statement_hash_rejects_unknown_tag(packages_db):
    lease = _grant(packages_db)

    with pytest.raises(ConsentScopeError):
        record_statement_hash(
            packages_db,
            family_id=FAMILY_ID,
            lease_id=lease.id,
            source_filename="statement.pdf",
            file_hash_sha256="b" * 64,
            cost_tag="生存成本",
        )


def test_wrapping_key_is_random_per_lease():
    from packages.domain.consent.crypto import generate_wrapping_key

    first = generate_wrapping_key()
    second = generate_wrapping_key()

    assert first != second
    assert len(first) == len(second)


def test_protected_key_round_trips_only_under_same_kek(monkeypatch):
    from packages.domain.consent import crypto as consent_crypto

    key = consent_crypto.generate_wrapping_key()
    protected = consent_crypto.protect_wrapping_key(key)
    assert consent_crypto.unprotect_wrapping_key(protected) == key

    monkeypatch.setattr(
        consent_crypto.settings,
        "CONSENT_KEK",
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    )
    with pytest.raises(ConsentCryptoError):
        consent_crypto.unprotect_wrapping_key(protected)


@pytest.mark.parametrize("bad_kek", ["", "not-a-fernet-key"])
def test_invalid_consent_kek_raises_instead_of_falling_back(monkeypatch, bad_kek):
    from packages.domain.consent import crypto as consent_crypto

    monkeypatch.setattr(consent_crypto.settings, "CONSENT_KEK", bad_kek)
    with pytest.raises(ConsentCryptoError):
        consent_crypto.protect_wrapping_key(b"x")
    with pytest.raises(ConsentCryptoError):
        consent_crypto.rewrap_wrapping_key(
            "encrypted", old_kek=bad_kek, new_kek=Fernet.generate_key().decode()
        )


def test_tampered_wrapped_token_raises(packages_db):
    lease = _grant(packages_db)
    lease.wrapped_token = lease.wrapped_token[:-4] + "AAAA"

    with pytest.raises(ConsentCryptoError):
        unwrap_lease_token(packages_db, lease)


def test_grant_failure_does_not_shred_previous_lease(packages_db, monkeypatch):
    from packages.domain.consent import crypto as consent_crypto

    first = _grant(packages_db)
    first_id = first.id
    good_kek = settings.CONSENT_KEK
    monkeypatch.setattr(consent_crypto.settings, "CONSENT_KEK", "")

    with pytest.raises(ConsentCryptoError):
        _grant(packages_db, user_id=USER_ID + 1)

    monkeypatch.setattr(consent_crypto.settings, "CONSENT_KEK", good_kek)
    packages_db.expire_all()
    stored = packages_db.get(ConsentLease, first_id)
    assert stored.status == "active"
    assert stored.wrapped_key_ciphertext is not None
    assert unwrap_lease_token(packages_db, stored) == TOKEN


def test_revalidate_gate_denies_after_expiry_without_status_change(packages_db):
    lease = _grant(packages_db)
    gate = evaluate_gate(packages_db, FAMILY_ID, SCOPE)
    assert gate.allowed is True

    later = datetime.now(UTC) + timedelta(days=400)

    assert revalidate_gate(packages_db, gate, now=later) is False
    packages_db.refresh(lease)
    assert lease.status == "active"


def test_gate_denies_shredded_and_undecryptable_leases(packages_db):
    lease = _grant(packages_db)
    lease.read_only_scope = False
    packages_db.flush()
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).reason == "not_read_only"
    lease.read_only_scope = True

    lease.wrapped_token = lease.wrapped_token[:-4] + "AAAA"
    packages_db.flush()
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).reason == "shredded"

    lease.wrapped_key_ciphertext = None
    packages_db.flush()
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).reason == "shredded"


def test_revalidate_gate_accepts_unchanged_active_lease(packages_db):
    _grant(packages_db)
    gate = evaluate_gate(packages_db, FAMILY_ID, SCOPE)

    assert gate.allowed is True
    assert revalidate_gate(packages_db, gate) is True


def test_append_consent_audit_rejects_unknown_event_type(packages_db):
    from packages.domain.consent.audit import append_consent_audit

    with pytest.raises(ValueError):
        append_consent_audit(
            packages_db, family_id=FAMILY_ID, event_type="consent.unknown"
        )


def test_parse_scope_rejects_malformed_inputs():
    for bad in ("{bad json", ["not", "a", "dict"], {"mailbox_source": "gmail"}):
        with pytest.raises(ConsentScopeError):
            parse_scope(bad)
