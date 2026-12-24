"""Hash-only statement ledger model: minimal columns, per-family uniqueness."""

from __future__ import annotations

import pytest
from sqlalchemy.exc import IntegrityError

from packages.db.models.statement_hash_ledger import StatementHashLedger

FAMILY_ID = 9_300_001


def _row(**overrides) -> StatementHashLedger:
    values = {
        "id": 1,
        "family_id": FAMILY_ID,
        "source_filename": "statement.pdf",
        "file_hash_sha256": "a" * 64,
        "mime": "application/pdf",
        "imap_uidvalidity": 42,
        "imap_uid": 1001,
        "consent_version": "v1",
    }
    values.update(overrides)
    return StatementHashLedger(**values)


def test_columns_are_minimal_and_content_free():
    columns = set(StatementHashLedger.__table__.columns.keys())

    assert columns == {
        "id",
        "family_id",
        "source_filename",
        "file_hash_sha256",
        "mime",
        "imap_uidvalidity",
        "imap_uid",
        "consent_version",
        "created_at",
    }
    for forbidden in ("content", "body", "raw", "parsed_text", "transaction_rows"):
        assert forbidden not in columns


def test_unique_constraint_is_family_scoped():
    unique = {
        tuple(col.name for col in constraint.columns)
        for constraint in StatementHashLedger.__table__.constraints
        if constraint.__class__.__name__ == "UniqueConstraint"
    }

    assert ("family_id", "file_hash_sha256") in unique


def test_duplicate_same_family_same_sha_is_rejected(packages_db):
    packages_db.add(_row())
    packages_db.flush()

    packages_db.add(_row(id=2))
    with pytest.raises(IntegrityError):
        packages_db.flush()


def test_same_sha_in_other_family_is_allowed(packages_db):
    packages_db.add(_row())
    packages_db.add(_row(id=2, family_id=FAMILY_ID + 1))
    packages_db.flush()

    assert packages_db.query(StatementHashLedger).count() == 2
