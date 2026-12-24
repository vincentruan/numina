"""Cost-tag dimension storage: same-table JSON columns and the merge migration."""

import importlib.util
import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect
from sqlalchemy.pool import StaticPool

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
)
from apps.backend.app.models.statement_transaction import StatementTransaction

MIGRATION_PATH = (
    Path(__file__).resolve().parents[2]
    / "apps/backend/alembic/versions/ct0104ctag0_add_cost_tag_scores.py"
)

_ITEMS = [
    {"tag": COST_TAG_SURVIVAL, "priority": 1, "confidence": 0.9},
    {"tag": COST_TAG_WASTE, "priority": 2, "confidence": 0.6},
]
_SCORES = {
    COST_TAG_SURVIVAL: 0.9,
    COST_TAG_INVESTMENT: 0.2,
    COST_TAG_WASTE: 0.6,
}


def _row(**overrides):
    values = {
        "family_id": 9_000_001,
        "bank": "招商银行",
        "posting_date": date(2026, 11, 3),
        "amount": Decimal("-58.40"),
        "currency": "CNY",
        "counterparty": "星巴克咖啡",
        "fingerprint": "a" * 64,
    }
    values.update(overrides)
    return StatementTransaction(**values)


class TestCostTagColumns:
    def test_scores_column_exists_on_ledger_table(self):
        columns = {c.name for c in StatementTransaction.__table__.columns}
        assert {"cost_tag", "cost_tag_scores"} <= columns

    def test_structured_round_trip(self, db):
        row = _row(
            cost_tag=json.dumps(_ITEMS, ensure_ascii=False),
            cost_tag_scores=json.dumps(_SCORES, ensure_ascii=False),
        )
        db.add(row)
        db.flush()

        assert row.get_cost_tag_items() == _ITEMS
        assert row.get_cost_tags() == [COST_TAG_SURVIVAL, COST_TAG_WASTE]
        assert row.get_cost_tag_scores() == _SCORES

    def test_legacy_string_row_reads_without_priority_or_confidence(self, db):
        row = _row(
            cost_tag=json.dumps([COST_TAG_SURVIVAL], ensure_ascii=False),
            cost_tag_scores=None,
        )
        db.add(row)
        db.flush()

        items = row.get_cost_tag_items()
        assert items == [{"tag": COST_TAG_SURVIVAL}]
        assert "priority" not in items[0]
        assert "confidence" not in items[0]
        assert row.get_cost_tag_scores() == {}

    def test_malformed_json_reads_safely(self, db):
        row = _row(cost_tag="{not-json", cost_tag_scores="not-json")
        db.add(row)
        db.flush()

        assert row.get_cost_tag_items() == []
        assert row.get_cost_tag_scores() == {}


def _migration_module():
    spec = importlib.util.spec_from_file_location("ct0104ctag0", MIGRATION_PATH)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _run_migration(engine, direction: str) -> None:
    module = _migration_module()
    with engine.connect() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            getattr(module, direction)()
        conn.commit()


def _migration_engine():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    with engine.begin() as conn:
        conn.execute(
            sa.text(
                """
                CREATE TABLE statement_transactions (
                    id INTEGER PRIMARY KEY,
                    family_id BIGINT NOT NULL,
                    cost_tag TEXT,
                    fingerprint VARCHAR(64) NOT NULL
                )
                """
            )
        )
    return engine


class TestMigration:
    def test_upgrade_adds_column_and_downgrade_removes_it(self):
        engine = _migration_engine()
        try:
            _run_migration(engine, "upgrade")
            assert "cost_tag_scores" in {
                c["name"] for c in inspect(engine).get_columns("statement_transactions")
            }

            _run_migration(engine, "downgrade")
            assert "cost_tag_scores" not in {
                c["name"] for c in inspect(engine).get_columns("statement_transactions")
            }
        finally:
            engine.dispose()

    def test_upgrade_is_idempotent(self):
        engine = _migration_engine()
        try:
            _run_migration(engine, "upgrade")
            _run_migration(engine, "upgrade")
            assert "cost_tag_scores" in {
                c["name"] for c in inspect(engine).get_columns("statement_transactions")
            }
        finally:
            engine.dispose()
