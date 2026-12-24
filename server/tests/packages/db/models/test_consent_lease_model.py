"""Tests for the consent-lease schema.

Covers the persistence contract the consent gate relies on: the per-lease
wrapped key/token columns, the "only filename + hash" statement record, the
verbatim cost-tag constraint, one active lease per family, and the production
requirement for an independent CONSENT_KEK.
"""

from __future__ import annotations

import os
import pathlib
import subprocess
import sys
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import BigInteger
from sqlalchemy.exc import IntegrityError

from packages.db.models.consent_lease import (
    COST_TAGS,
    ConsentLease,
    ConsentStatementRecord,
)
from packages.db.session import Base

_NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)
_SERVER_ROOT = str(
    pathlib.Path(__file__).resolve().parents[4]
)  # tests/packages/db/models -> server/


def _lease(**overrides) -> ConsentLease:
    fields = {
        "family_id": 1001,
        "user_id": 2001,
        "agreement_version": "v1",
        "agreement_text_hash": "a" * 64,
        "scope_json": '{"mailbox_source": ["gmail"], "data_categories": ["statements"]}',
        "expires_at": _NOW + timedelta(days=180),
        "wrapped_key_ciphertext": "wrapped-key",
        "wrapped_token": "wrapped-token",
    }
    fields.update(overrides)
    return ConsentLease(**fields)


def test_lease_round_trips_with_bigint_ids(packages_db):
    lease = _lease()
    packages_db.add(lease)
    packages_db.flush()

    stored = packages_db.get(ConsentLease, lease.id)
    assert stored is not None
    assert stored.status == "active"
    assert stored.read_only_scope is True
    assert stored.agreement_text_hash == "a" * 64
    assert stored.expires_at.tzinfo is not None

    for name in ("id", "family_id", "user_id"):
        assert isinstance(ConsentLease.__table__.c[name].type, BigInteger)


def test_statement_record_keeps_only_filename_and_hash(packages_db):
    lease = _lease()
    packages_db.add(lease)
    packages_db.flush()

    record = ConsentStatementRecord(
        family_id=1001,
        lease_id=lease.id,
        source_filename="2026-11-statement.pdf",
        file_hash_sha256="b" * 64,
        cost_tag=COST_TAGS[0],
    )
    packages_db.add(record)
    packages_db.flush()

    columns = set(ConsentStatementRecord.__table__.c.keys())
    assert columns == {
        "id",
        "family_id",
        "lease_id",
        "source_filename",
        "file_hash_sha256",
        "cost_tag",
        "processed_at",
        "destroyed_at",
    }
    for forbidden in ("content", "body", "raw", "parsed_text", "attachment"):
        assert forbidden not in columns


@pytest.mark.parametrize("tag", COST_TAGS)
def test_cost_tag_constraint_accepts_verbatim_tags(packages_db, tag):
    lease = _lease()
    packages_db.add(lease)
    packages_db.flush()

    packages_db.add(
        ConsentStatementRecord(
            family_id=1001,
            lease_id=lease.id,
            source_filename="s.pdf",
            file_hash_sha256="c" * 64,
            cost_tag=tag,
        )
    )
    packages_db.flush()


def test_cost_tag_constraint_rejects_paraphrase(packages_db):
    lease = _lease()
    packages_db.add(lease)
    packages_db.flush()

    packages_db.add(
        ConsentStatementRecord(
            family_id=1001,
            lease_id=lease.id,
            source_filename="s.pdf",
            file_hash_sha256="d" * 64,
            cost_tag="生存成本",
        )
    )
    with pytest.raises(IntegrityError):
        packages_db.flush()


def test_only_one_active_lease_per_family(packages_db):
    packages_db.add(_lease())
    packages_db.flush()

    packages_db.add(_lease(user_id=2002, wrapped_key_ciphertext="other"))
    with pytest.raises(IntegrityError):
        packages_db.flush()


def test_new_active_lease_allowed_after_expiry_or_revocation(packages_db):
    first = _lease()
    packages_db.add(first)
    packages_db.flush()

    first.status = "revoked"
    packages_db.flush()

    second = _lease(user_id=2002)
    packages_db.add(second)
    packages_db.flush()

    second.status = "expired"
    packages_db.flush()

    packages_db.add(_lease(user_id=2003))
    packages_db.flush()


def test_consent_tables_are_registered_in_metadata():
    for table in (
        "consent_leases",
        "consent_statement_records",
        "consent_audit_events",
    ):
        assert table in Base.metadata.tables


def test_family_backup_payload_excludes_consent_credentials(packages_db):
    packages_db.add(_lease())
    packages_db.flush()

    from packages.domain.backup.service import export_family_data

    payload = export_family_data(packages_db, 1001)
    serialized = repr(payload)

    assert "wrapped_key_ciphertext" not in serialized
    assert "wrapped_token" not in serialized
    assert "wrapped-key" not in serialized
    assert "wrapped-token" not in serialized


def test_production_requires_consent_kek():
    env = {
        **os.environ,
        "ENVIRONMENT": "production",
        "ALLOW_SQLITE": "1",
        "CONSENT_KEK": "",
        "AI_ENCRYPTION_KEY": "TWkvLCaoHF_ZlwIUzytBOveIw5wmZj4ggVjWMgJr9BM=",
        "STORAGE_ENCRYPTION_KEY": "TWkvLCaoHF_ZlwIUzytBOveIw5wmZj4ggVjWMgJr9BM=",
        "SECRET_KEY": "test-secret",
        "CORS_ORIGINS": '["https://example.com"]',
        "DATABASE_URL": "sqlite:///:memory:",
        "PYTHONPATH": _SERVER_ROOT,
    }
    result = subprocess.run(
        [sys.executable, "-c", "import packages.core.settings"],
        cwd=_SERVER_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )

    assert result.returncode != 0
    assert "CONSENT_KEK" in result.stderr


def test_production_rejects_malformed_consent_kek():
    env = {
        **os.environ,
        "ENVIRONMENT": "production",
        "ALLOW_SQLITE": "1",
        "CONSENT_KEK": "YOUR_CONSENT_KEK_HERE",
        "AI_ENCRYPTION_KEY": "TWkvLCaoHF_ZlwIUzytBOveIw5wmZj4ggVjWMgJr9BM=",
        "STORAGE_ENCRYPTION_KEY": "TWkvLCaoHF_ZlwIUzytBOveIw5wmZj4ggVjWMgJr9BM=",
        "SECRET_KEY": "test-secret",
        "CORS_ORIGINS": '["https://example.com"]',
        "DATABASE_URL": "sqlite:///:memory:",
        "PYTHONPATH": _SERVER_ROOT,
    }
    result = subprocess.run(
        [sys.executable, "-c", "import packages.core.settings"],
        cwd=_SERVER_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )

    assert result.returncode != 0
    assert "CONSENT_KEK" in result.stderr


def test_align_schema_preserves_partial_unique_index(tmp_path):
    """The startup align_schema path must not drop WHERE status = 'active'."""
    from sqlalchemy import create_engine, inspect, text

    from apps.backend.app.services.db_migrate import align_schema

    engine = create_engine(f"sqlite:///{tmp_path / 'align.db'}")
    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)
    for idx in inspector.get_indexes("consent_leases"):
        if idx["name"] == "uq_consent_leases_family_active":
            assert bool(idx["unique"]) is True
            assert "sqlite_where" in idx.get("dialect_options", {})

    # Drop the partial index, then let align_schema recreate it.
    with engine.begin() as conn:
        conn.execute(text("DROP INDEX uq_consent_leases_family_active"))

    summary = align_schema(engine)
    assert "consent_leases.uq_consent_leases_family_active" in summary["indexes_added"]

    sql = inspect(engine).get_indexes("consent_leases")
    target = next(i for i in sql if i["name"] == "uq_consent_leases_family_active")
    assert bool(target["unique"]) is True
    with engine.begin() as conn:
        ddl = conn.execute(
            text(
                "SELECT sql FROM sqlite_master WHERE name='uq_consent_leases_family_active'"
            )
        ).scalar()
    assert "WHERE status = 'active'" in ddl
    engine.dispose()


def test_alembic_migration_matches_orm(tmp_path):
    import os
    import subprocess
    import sys

    from sqlalchemy import create_engine, inspect, text

    db_path = tmp_path / "migrated.db"
    ini = pathlib.Path(_SERVER_ROOT) / "apps" / "backend" / "alembic.ini"
    env = {
        **os.environ,
        "DATABASE_URL": f"sqlite:///{db_path}",
        "CACHE_BACKEND": "memory",
        "PYTHONPATH": _SERVER_ROOT,
    }
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", str(ini), "stamp", "f2k00002"],
        cwd=_SERVER_ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", str(ini), "upgrade", "head"],
        cwd=_SERVER_ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )

    engine = create_engine(f"sqlite:///{db_path}")
    inspector = inspect(engine)
    cols = {c["name"]: c for c in inspector.get_columns("consent_leases")}
    orm_cols = ConsentLease.__table__.c
    assert set(cols) == set(orm_cols.keys())
    for name, col in cols.items():
        assert col["nullable"] == orm_cols[name].nullable, name
    with engine.begin() as conn:
        ddl = conn.execute(
            text(
                "SELECT sql FROM sqlite_master WHERE name='uq_consent_leases_family_active'"
            )
        ).scalar()
    assert "WHERE status = 'active'" in ddl
    engine.dispose()
