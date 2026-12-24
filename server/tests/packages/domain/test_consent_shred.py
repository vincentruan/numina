"""Revocation = cryptographic shred.

These tests pin the promise the product makes to users: after revocation the
mailbox token cannot be recovered, history that only contains filenames and
hashes survives, the consent audit trail is never purged, and the key-
encryption key can be rotated without losing live leases.
"""

from __future__ import annotations

import base64
import hashlib
from datetime import UTC, datetime, timedelta

import pytest
from cryptography.fernet import Fernet, InvalidToken

from packages.core.settings import settings
from packages.db.models.consent_lease import (
    COST_TAGS,
    ConsentAuditEvent,
    ConsentLease,
    ConsentStatementRecord,
)
from packages.db.models.security_audit_log import SecurityAuditLog
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.crypto import (
    ConsentCryptoError,
    generate_wrapping_key,
    rewrap_wrapping_key,
    unprotect_wrapping_key,
)
from packages.domain.consent.service import (
    ConsentError,
    evaluate_gate,
    grant_lease,
    record_statement_hash,
    revoke_lease,
    rotate_consent_kek,
    unwrap_lease_token,
)

FAMILY_ID = 8101
USER_ID = 8102
SCOPE = {"mailbox_source": ["gmail"], "data_categories": ["statements"]}
TOKEN = "fixture-readonly-token"


def _secret_key_fernet(secret: str | None = None) -> Fernet:
    """The derivation config_crypto would use — must never unlock a lease key."""
    return Fernet(
        base64.urlsafe_b64encode(
            hashlib.sha256((secret or settings.SECRET_KEY).encode()).digest()
        )
    )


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


def test_revocation_nulls_key_and_blocks_unwrap(packages_db):
    from packages.domain.consent.crypto import unprotect_wrapping_key

    lease = _grant(packages_db)
    original_key = unprotect_wrapping_key(lease.wrapped_key_ciphertext)
    wrapped_token = lease.wrapped_token

    revoke_lease(packages_db, lease.id)
    packages_db.expire_all()
    stored = packages_db.get(ConsentLease, lease.id)

    assert stored.status == "revoked"
    assert stored.wrapped_key_ciphertext is None
    # The token ciphertext remains in storage, but the key needed to decrypt it
    # is gone: even the original per-lease key cannot be recovered from the row.
    assert stored.wrapped_token == wrapped_token
    with pytest.raises(ConsentCryptoError):
        unwrap_lease_token(packages_db, stored)
    assert original_key
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).allowed is False


def test_revoked_token_is_unrecoverable_from_storage(packages_db):
    """Spec U5: once the key column is gone, no stored/config key can decrypt the token."""
    lease = _grant(packages_db)
    original_key = unprotect_wrapping_key(lease.wrapped_key_ciphertext)
    wrapped_token = lease.wrapped_token
    # Before revocation the per-lease key does unlock the token.
    assert Fernet(original_key).decrypt(wrapped_token.encode()) == TOKEN.encode()

    revoke_lease(packages_db, lease.id)
    packages_db.expire_all()
    stored = packages_db.get(ConsentLease, lease.id)

    assert stored.wrapped_key_ciphertext is None
    assert stored.wrapped_token == wrapped_token
    # The only key that could decrypt the token is no longer recoverable from storage.
    with pytest.raises(ConsentCryptoError):
        unwrap_lease_token(packages_db, stored)
    for candidate in (_secret_key_fernet(), Fernet(Fernet.generate_key())):
        with pytest.raises(InvalidToken):
            candidate.decrypt(wrapped_token.encode())


def test_per_lease_key_is_not_derived_from_secret_key(packages_db):
    lease = _grant(packages_db)

    per_lease_key = unprotect_wrapping_key(lease.wrapped_key_ciphertext)
    derived = _secret_key_fernet()

    assert isinstance(per_lease_key, bytes) and len(per_lease_key) == 44
    with pytest.raises(InvalidToken):
        derived.decrypt(lease.wrapped_token.encode())
    assert generate_wrapping_key() != generate_wrapping_key()


def test_history_survives_revocation_and_stops_growing(packages_db):
    lease = _grant(packages_db)
    record = record_statement_hash(
        packages_db,
        family_id=FAMILY_ID,
        lease_id=lease.id,
        source_filename="2026-11-statement.pdf",
        file_hash_sha256="a" * 64,
        cost_tag=COST_TAGS[0],
    )

    revoke_lease(packages_db, lease.id)
    packages_db.expire_all()

    stored = packages_db.get(ConsentStatementRecord, record.id)
    assert stored is not None
    assert stored.source_filename == "2026-11-statement.pdf"
    assert stored.file_hash_sha256 == "a" * 64
    assert stored.cost_tag == COST_TAGS[0]

    # The gate is closed, so no new processing can add rows.
    assert evaluate_gate(packages_db, FAMILY_ID, SCOPE).allowed is False


def test_consent_audit_is_never_purged(monkeypatch):
    """The 90-day retention purge reads only SecurityAuditLog.

    Runs against a dedicated engine because the purge owns (and closes) its
    session, which would detach the shared test session.
    """
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    import packages.domain.audit.service as audit_service
    from packages.db.session import Base

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine)
    session = factory()
    session.add(
        ConsentAuditEvent(
            family_id=FAMILY_ID, lease_id=11, event_type="consent.granted"
        )
    )
    session.add(
        ConsentAuditEvent(
            family_id=FAMILY_ID,
            lease_id=11,
            event_type="consent.revoked",
            revoked_at=datetime.now(UTC),
        )
    )
    session.add(
        SecurityAuditLog(
            event_type="login",
            outcome="success",
            family_id=FAMILY_ID,
            created_at=datetime.now(UTC) - timedelta(days=400),
        )
    )
    session.commit()

    monkeypatch.setattr(audit_service, "SessionLocal", factory)
    audit_service.purge_old_audit_logs(retention_days=0)

    fresh = factory()
    try:
        # The old security row is gone (the purge's own audit row remains).
        assert fresh.query(SecurityAuditLog).filter_by(event_type="login").count() == 0
        assert fresh.query(ConsentAuditEvent).count() == 2
    finally:
        fresh.close()
        session.close()


def test_kek_rotation_rewraps_live_leases(packages_db, monkeypatch):
    lease = _grant(packages_db)
    old_kek = settings.CONSENT_KEK
    new_kek = Fernet.generate_key().decode()

    count = rotate_consent_kek(packages_db, old_kek=old_kek, new_kek=new_kek)

    assert count == 1
    monkeypatch.setattr(settings, "CONSENT_KEK", new_kek)
    assert unwrap_lease_token(packages_db, lease) == TOKEN

    monkeypatch.setattr(settings, "CONSENT_KEK", old_kek)
    with pytest.raises(ConsentCryptoError):
        unprotect_wrapping_key(lease.wrapped_key_ciphertext)


def test_kek_rotation_skips_shredded_leases(packages_db):
    lease = _grant(packages_db)
    revoke_lease(packages_db, lease.id)
    new_kek = Fernet.generate_key().decode()

    count = rotate_consent_kek(
        packages_db, old_kek=settings.CONSENT_KEK, new_kek=new_kek
    )

    assert count == 0
    assert lease.wrapped_key_ciphertext is None


def test_kek_rotation_skips_lapsed_unswept_lease(packages_db, monkeypatch):
    """A lease past expiry is not live (KTD1) even before the sweep runs."""
    lease = _grant(packages_db)
    lease.expires_at = datetime.now(UTC) - timedelta(days=1)
    packages_db.flush()
    new_kek = Fernet.generate_key().decode()

    count = rotate_consent_kek(
        packages_db, old_kek=settings.CONSENT_KEK, new_kek=new_kek
    )

    assert count == 0
    assert lease.wrapped_key_ciphertext is not None
    monkeypatch.setattr(settings, "CONSENT_KEK", new_kek)
    with pytest.raises(ConsentCryptoError):
        unwrap_lease_token(packages_db, lease)


def test_rewrap_rejects_wrong_old_kek():
    key = generate_wrapping_key()
    from packages.domain.consent.crypto import protect_wrapping_key

    ciphertext = protect_wrapping_key(key)

    with pytest.raises(ConsentCryptoError):
        rewrap_wrapping_key(
            ciphertext,
            old_kek=Fernet.generate_key().decode(),
            new_kek=Fernet.generate_key().decode(),
        )


def test_revoking_expired_lease_does_not_append_false_revoke_event(packages_db):
    from packages.domain.consent.service import expire_lease

    lease = _grant(packages_db)
    expire_lease(packages_db, lease)

    with pytest.raises(ConsentError):
        revoke_lease(packages_db, lease.id)

    packages_db.expire_all()
    stored = packages_db.get(ConsentLease, lease.id)
    assert stored.status == "expired"
    assert stored.revoked_at is None
    assert (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.revoked")
        .count()
        == 0
    )


def test_expire_sweep_does_not_overwrite_revoked_lease(packages_db):
    lease = _grant(packages_db)
    revoke_lease(packages_db, lease.id)
    revoked_at = lease.revoked_at

    from packages.domain.consent.service import expire_lapsed_leases

    # Force the revoked lease past its expiry and run the sweep.
    lease.expires_at = datetime.now(UTC) - timedelta(days=1)
    packages_db.flush()
    assert expire_lapsed_leases(packages_db) == 0

    # Only an active lease past expiry is eligible for the sweep.
    assert (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.expired")
        .count()
        == 0
    )
    assert lease.revoked_at == revoked_at
