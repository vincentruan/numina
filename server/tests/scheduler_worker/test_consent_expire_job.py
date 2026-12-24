"""Behaviour of consent_lease_expire_job and the gate it backs.

Expiry must be equivalent to revocation for the credential: the lapsed lease
stops passing the gate *and* its wrapped key is destroyed. The sweep is also
idempotent, so a daily run cannot pile up duplicate audit entries.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import apps.scheduler_worker.jobs as jobs_module
from apps.scheduler_worker.jobs import consent_lease_expire_job
from packages.db.models.consent_lease import ConsentAuditEvent, ConsentLease
from packages.db.session import Base
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.crypto import (
    generate_wrapping_key,
    protect_wrapping_key,
    wrap_token,
)
from packages.domain.consent.service import evaluate_gate

FAMILY_ID = 9101
SCOPE = {"mailbox_source": ["gmail"], "data_categories": ["statements"]}


@pytest.fixture()
def db_session(monkeypatch):
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    monkeypatch.setattr(jobs_module, "SessionLocal", factory, raising=True)
    session = factory()
    try:
        yield session
    finally:
        session.close()


def _lease(db, *, expires_in_days: int, status: str = "active") -> ConsentLease:
    now = datetime.now(UTC)
    wrapping_key = generate_wrapping_key()
    lease = ConsentLease(
        family_id=FAMILY_ID,
        user_id=9201,
        agreement_version=CURRENT_AGREEMENT_VERSION,
        agreement_text_hash=current_agreement_hash(),
        scope_json='{"mailbox_source": ["gmail"], "data_categories": ["statements"]}',
        expires_at=now + timedelta(days=expires_in_days),
        status=status,
        wrapped_key_ciphertext=protect_wrapping_key(wrapping_key),
        wrapped_token=wrap_token("fixture-readonly-token", wrapping_key),
    )
    db.add(lease)
    db.commit()
    return lease


def test_lapsed_lease_is_expired_and_shredded(db_session):
    from packages.domain.consent.crypto import ConsentCryptoError
    from packages.domain.consent.service import unwrap_lease_token

    lease = _lease(db_session, expires_in_days=-1)
    lease_id = lease.id

    consent_lease_expire_job()

    db_session.expire_all()
    stored = db_session.get(ConsentLease, lease_id)
    assert stored.status == "expired"
    assert stored.wrapped_key_ciphertext is None
    with pytest.raises(ConsentCryptoError):
        unwrap_lease_token(db_session, stored)
    events = (
        db_session.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.expired")
        .all()
    )
    assert len(events) == 1


def test_second_run_appends_no_duplicate_audit(db_session):
    lease = _lease(db_session, expires_in_days=-1)

    consent_lease_expire_job()
    consent_lease_expire_job()

    assert (
        db_session.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.expired")
        .count()
        == 1
    )


def test_future_lease_is_left_active(db_session):
    lease = _lease(db_session, expires_in_days=30)
    lease_id = lease.id

    consent_lease_expire_job()

    db_session.expire_all()
    stored = db_session.get(ConsentLease, lease_id)
    assert stored.status == "active"
    assert stored.wrapped_key_ciphertext == lease.wrapped_key_ciphertext
    assert db_session.query(ConsentAuditEvent).filter_by(lease_id=lease.id).count() == 0


def test_revoked_lease_is_not_re_expired(db_session):
    lease = _lease(db_session, expires_in_days=-1, status="revoked")

    consent_lease_expire_job()

    db_session.expire_all()
    assert db_session.get(ConsentLease, lease.id).status == "revoked"
    assert (
        db_session.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.expired")
        .count()
        == 0
    )


def test_gate_denies_every_invalid_lease_state(db_session):
    assert evaluate_gate(db_session, FAMILY_ID, SCOPE).reason == "no_lease"

    expired = _lease(db_session, expires_in_days=30)
    assert evaluate_gate(db_session, FAMILY_ID, SCOPE).allowed is True

    expired.status = "revoked"
    db_session.commit()
    assert evaluate_gate(db_session, FAMILY_ID, SCOPE).reason == "no_lease"

    expired.status = "active"
    expired.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db_session.commit()
    assert evaluate_gate(db_session, FAMILY_ID, SCOPE).reason == "expired"

    expired.expires_at = datetime.now(UTC) + timedelta(days=30)
    expired.agreement_text_hash = "0" * 64
    db_session.commit()
    assert evaluate_gate(db_session, FAMILY_ID, SCOPE).reason == "agreement_mismatch"

    expired.agreement_text_hash = current_agreement_hash()
    db_session.commit()
    assert (
        evaluate_gate(db_session, FAMILY_ID, {"mailbox_source": ["outlook"]}).reason
        == "out_of_scope"
    )


def test_one_failed_lease_does_not_block_other_shreds(db_session, monkeypatch):
    from packages.domain.consent import service as consent_service

    lease_a = _lease(db_session, expires_in_days=-1)
    lease_a_id = lease_a.id
    second = ConsentLease(
        family_id=FAMILY_ID + 1,
        user_id=9202,
        agreement_version=CURRENT_AGREEMENT_VERSION,
        agreement_text_hash=current_agreement_hash(),
        scope_json='{"mailbox_source": ["gmail"], "data_categories": ["statements"]}',
        expires_at=datetime.now(UTC) - timedelta(days=1),
        status="active",
        wrapped_key_ciphertext=protect_wrapping_key(generate_wrapping_key()),
        wrapped_token="wrapped-token",
    )
    db_session.add(second)
    db_session.commit()
    lease_b_id = second.id

    original_expire = consent_service.expire_lease

    def _flaky_expire(db, lease):
        if lease.id == lease_a_id:
            raise RuntimeError("simulated single-lease failure")
        return original_expire(db, lease)

    monkeypatch.setattr(consent_service, "expire_lease", _flaky_expire)

    consent_lease_expire_job()

    db_session.expire_all()
    assert db_session.get(ConsentLease, lease_a_id).status == "active"
    assert db_session.get(ConsentLease, lease_a_id).wrapped_key_ciphertext is not None
    assert db_session.get(ConsentLease, lease_b_id).status == "expired"
    assert db_session.get(ConsentLease, lease_b_id).wrapped_key_ciphertext is None
    assert (
        db_session.query(ConsentAuditEvent)
        .filter_by(lease_id=lease_a_id, event_type="consent.expired")
        .count()
        == 0
    )


def test_expiry_job_registered_with_required_flags(monkeypatch):
    import apps.scheduler_worker.scheduler as scheduler_module

    added = []
    monkeypatch.setattr(
        scheduler_module.scheduler,
        "add_job",
        lambda func, **kwargs: added.append((func, kwargs)),
    )

    scheduler_module.setup_all_jobs()

    matches = [
        kwargs
        for func, kwargs in added
        if getattr(func, "__name__", "") == "consent_lease_expire_job"
    ]
    assert len(matches) == 1
    assert matches[0]["max_instances"] == 1
    assert matches[0]["coalesce"] is True
    assert matches[0]["replace_existing"] is True
