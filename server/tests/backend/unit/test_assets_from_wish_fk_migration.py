"""Regression test for the ``fk_assets_from_wish_id`` repair migration.

``align_schema`` can add ``assets.from_wish_id`` before the original migration
runs, causing the original migration to skip both the column and its foreign
key. The repair migration must add the missing foreign key exactly once, on
both fresh and drifted databases.
"""

import importlib

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

MIGRATION_MODULE = "apps.backend.alembic.versions.f2k00001_assets_from_wish_fk"
FK_NAME = "fk_assets_from_wish_id"
_REAL_INSPECT = sa.inspect


def _make_engine():
    return create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )


def _prepare_drifted_schema(engine):
    with engine.begin() as conn:
        conn.execute(sa.text("CREATE TABLE wishes (id INTEGER PRIMARY KEY)"))
        conn.execute(
            sa.text(
                "CREATE TABLE assets ("
                "id INTEGER PRIMARY KEY, "
                "family_id INTEGER, "
                "from_wish_id INTEGER)"
            )
        )


def _load_migration(engine, monkeypatch):
    module = importlib.import_module(MIGRATION_MODULE)
    connection = engine.connect()
    ctx = MigrationContext.configure(connection)
    monkeypatch.setattr(module, "op", Operations(ctx))
    return module, connection


def _from_wish_fk_count(connection):
    return sum(
        1
        for fk in _REAL_INSPECT(connection).get_foreign_keys("assets")
        if fk.get("constrained_columns") == ["from_wish_id"]
        and fk.get("referred_table") == "wishes"
        and fk.get("referred_columns") == ["id"]
    )


def test_repair_migration_adds_fk_once_and_is_idempotent(monkeypatch):
    engine = _make_engine()
    _prepare_drifted_schema(engine)
    migration, connection = _load_migration(engine, monkeypatch)

    migration.upgrade()

    assert _from_wish_fk_count(connection) == 1
    assert any(
        fk.get("name") == FK_NAME
        for fk in _REAL_INSPECT(connection).get_foreign_keys("assets")
    )

    # Re-running must not create a duplicate constraint.
    migration.upgrade()

    assert _from_wish_fk_count(connection) == 1


def test_repair_migration_downgrade_removes_fk(monkeypatch):
    engine = _make_engine()
    _prepare_drifted_schema(engine)
    migration, connection = _load_migration(engine, monkeypatch)

    migration.upgrade()
    migration.downgrade()

    assert _from_wish_fk_count(connection) == 0
