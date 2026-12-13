"""Align misconception_detections.misconception_id with the ORM model.

Revision ID: f2k00002
Revises: f2k00001

The model declares NOT NULL with ON DELETE CASCADE, while migration
mc001misc0002 left the database nullable with ON DELETE SET NULL. This repair
converges the database to the model. It fails explicitly if NULL rows exist,
so no detection history is silently deleted.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f2k00002"
down_revision: str | None = "f2k00001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

FK_NAME = "misconception_detections_misconception_id_fkey"


def _column_is_nullable(inspector: sa.Inspector) -> bool:
    column = next(
        c
        for c in inspector.get_columns("misconception_detections")
        if c["name"] == "misconception_id"
    )
    return bool(column["nullable"])


def _matching_fk_count(inspector: sa.Inspector, ondelete: str) -> int:
    return sum(
        1
        for fk in inspector.get_foreign_keys("misconception_detections")
        if fk.get("constrained_columns") == ["misconception_id"]
        and fk.get("referred_table") == "misconceptions"
        and fk.get("referred_columns") == ["id"]
        and fk.get("options", {}).get("ondelete") == ondelete
    )


def _has_matching_fk(inspector: sa.Inspector, ondelete: str) -> bool:
    return _matching_fk_count(inspector, ondelete) > 0


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not _column_is_nullable(inspector) and _has_matching_fk(inspector, "CASCADE"):
        return

    # Refuse to run rather than deleting detection history.
    if bind.execute(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM misconception_detections "
            "WHERE misconception_id IS NULL)"
        )
    ).scalar_one():
        raise ValueError(
            "Cannot align misconception_detections.misconception_id: "
            "NULL misconception_id rows exist"
        )

    set_null_count = _matching_fk_count(inspector, "SET NULL")
    cascade_count = _matching_fk_count(inspector, "CASCADE")

    if bind.dialect.name == "sqlite":
        with op.batch_alter_table("misconception_detections") as batch_op:
            batch_op.alter_column(
                "misconception_id",
                existing_type=sa.BigInteger(),
                nullable=False,
            )
            for _ in range(set_null_count):
                batch_op.drop_constraint(FK_NAME, type_="foreignkey")
            if not cascade_count:
                batch_op.create_foreign_key(
                    FK_NAME,
                    "misconceptions",
                    ["misconception_id"],
                    ["id"],
                    ondelete="CASCADE",
                )
        return

    op.execute(
        "ALTER TABLE misconception_detections "
        "ALTER COLUMN misconception_id SET NOT NULL"
    )
    for _ in range(set_null_count):
        op.drop_constraint(FK_NAME, "misconception_detections", type_="foreignkey")
    if not cascade_count:
        op.create_foreign_key(
            FK_NAME,
            "misconception_detections",
            "misconceptions",
            ["misconception_id"],
            ["id"],
            ondelete="CASCADE",
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if _column_is_nullable(inspector) and _has_matching_fk(inspector, "SET NULL"):
        return

    cascade_count = _matching_fk_count(inspector, "CASCADE")
    set_null_count = _matching_fk_count(inspector, "SET NULL")

    if bind.dialect.name == "sqlite":
        with op.batch_alter_table("misconception_detections") as batch_op:
            for _ in range(cascade_count):
                batch_op.drop_constraint(FK_NAME, type_="foreignkey")
            if not set_null_count:
                batch_op.create_foreign_key(
                    FK_NAME,
                    "misconceptions",
                    ["misconception_id"],
                    ["id"],
                    ondelete="SET NULL",
                )
            batch_op.alter_column(
                "misconception_id",
                existing_type=sa.BigInteger(),
                nullable=True,
            )
        return

    for _ in range(cascade_count):
        op.drop_constraint(FK_NAME, "misconception_detections", type_="foreignkey")
    if not set_null_count:
        op.create_foreign_key(
            FK_NAME,
            "misconception_detections",
            "misconceptions",
            ["misconception_id"],
            ["id"],
            ondelete="SET NULL",
        )
    op.execute(
        "ALTER TABLE misconception_detections "
        "ALTER COLUMN misconception_id DROP NOT NULL"
    )
