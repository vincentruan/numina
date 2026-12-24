"""CLI entry point for CONSENT_KEK rotation (U5.3)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from cryptography.fernet import Fernet

from packages.core.settings import settings
from packages.db.models.consent_lease import ConsentLease
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.service import unwrap_lease_token


def test_rotate_cli_rewraps_live_leases(monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    import apps.backend.scripts.rotate_consent_kek as cli

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    from packages.db.session import Base

    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    from packages.domain.consent.crypto import protect_wrapping_key, wrap_token

    key = Fernet.generate_key()
    db = factory()
    db.add(
        ConsentLease(
            family_id=9301,
            user_id=9302,
            agreement_version=CURRENT_AGREEMENT_VERSION,
            agreement_text_hash=current_agreement_hash(),
            scope_json='{"mailbox_source": ["gmail"]}',
            expires_at=datetime.now(UTC) + timedelta(days=30),
            status="active",
            wrapped_key_ciphertext=protect_wrapping_key(key),
            wrapped_token=wrap_token("fixture-readonly-token", key),
        )
    )
    db.commit()
    db.close()

    monkeypatch.setattr(cli, "SessionLocal", factory)
    old_kek = settings.CONSENT_KEK
    new_kek = Fernet.generate_key().decode()

    assert cli.main(["--old-kek", old_kek, "--new-kek", new_kek]) == 0

    monkeypatch.setattr(settings, "CONSENT_KEK", new_kek)
    fresh = factory()
    try:
        lease = fresh.query(ConsentLease).one()
        assert unwrap_lease_token(fresh, lease) == "fixture-readonly-token"
    finally:
        fresh.close()


def test_rotate_cli_requires_both_keys():
    import apps.backend.scripts.rotate_consent_kek as cli

    with pytest.raises(SystemExit):
        cli.main(["--old-kek", "only-one"])
