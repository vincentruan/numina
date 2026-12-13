"""Alignment test for misconception_detections.misconception_id.

The ORM now declares ``NOT NULL`` with ``ON DELETE CASCADE``, but the database
was left at the earlier nullable + ``SET NULL`` migration state. The repair
migration must converge the database to the model, be idempotent, and refuse
to run when NULL rows would make ``SET NOT NULL`` unsafe.
"""

import importlib

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

MIGRATION_MODULE = (
    "apps.backend.alembic.versions.f2k00002_misconception_detection_fk_align"
)
FK_NAME = "misconception_detections_misconception_id_fkey"
_REAL_INSPECT = sa.inspect


def _make_engine():
    return create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )


def _prepare_schema(engine, *, with_null=False):
    with engine.begin() as conn:
        conn.execute(sa.text("CREATE TABLE misconceptions (id INTEGER PRIMARY KEY)"))
        conn.execute(
            sa.text(
                "CREATE TABLE misconception_detections ("
                "id INTEGER PRIMARY KEY, "
                "misconception_id INTEGER REFERENCES misconceptions(id) "
                "ON DELETE SET NULL)"
            )
        )
        if with_null:
            conn.execute(
                sa.text(
                    "INSERT INTO misconception_detections (misconception_id) "
                    "VALUES (NULL)"
                )
            )


def _load_migration(engine, monkeypatch):
    module = importlib.import_module(MIGRATION_MODULE)
    connection = engine.connect()
    ctx = MigrationContext.configure(connection)
    monkeypatch.setattr(module, "op", Operations(ctx))
    return module, connection


def _misconception_fk(connection):
    fks = [
        fk
        for fk in _REAL_INSPECT(connection).get_foreign_keys("misconception_detections")
        if fk.get("constrained_columns") == ["misconception_id"]
        and fk.get("referred_table") == "misconceptions"
    ]
    assert len(fks) == 1
    return fks[0]


def _is_nullable(connection):
    column = next(
        c
        for c in _REAL_INSPECT(connection).get_columns("misconception_detections")
        if c["name"] == "misconception_id"
    )
    return bool(column["nullable"])


def test_repair_migration_aligns_fk_and_is_idempotent(monkeypatch):
    engine = _make_engine()
    _prepare_schema(engine)
    migration, connection = _load_migration(engine, monkeypatch)

    migration.upgrade()

    fk = _misconception_fk(connection)
    assert fk.get("name") == FK_NAME
    assert fk.get("options", {}).get("ondelete") == "CASCADE"
    assert not _is_nullable(connection)

    # Re-running is a no-op at both the SQL and constraint level.
    migration.upgrade()

    assert _is_nullable(connection) is False
    assert (
        len(
            [
                fk
                for fk in _REAL_INSPECT(connection).get_foreign_keys(
                    "misconception_detections"
                )
                if fk.get("constrained_columns") == ["misconception_id"]
            ]
        )
        == 1
    )


def test_repair_migration_refuses_null_rows(monkeypatch):
    engine = _make_engine()
    _prepare_schema(engine, with_null=True)
    migration, _connection = _load_migration(engine, monkeypatch)

    with pytest.raises(ValueError, match="NULL misconception_id"):
        migration.upgrade()


def test_repair_migration_downgrade_restores_nullable_set_null(monkeypatch):
    engine = _make_engine()
    _prepare_schema(engine)
    migration, connection = _load_migration(engine, monkeypatch)

    migration.upgrade()
    migration.downgrade()

    fk = _misconception_fk(connection)
    assert fk.get("options", {}).get("ondelete") == "SET NULL"
    assert _is_nullable(connection)
