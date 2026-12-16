"""Add missing assets.from_wish_id foreign key.

Revision ID: f2k00001
Revises: st0102deflt0

The original migration c7583a86bst1 added ``assets.from_wish_id`` and its
foreign key in one guarded block. When ``align_schema`` had already added the
column at boot, that whole block was skipped, leaving a column without its
foreign key. This repair adds only the missing constraint and is safe to run
against both drifted and fresh databases.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f2k00001"
down_revision: str | None = "st0102deflt0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

FK_NAME = "fk_assets_from_wish_id"


def _has_fk(inspector: sa.Inspector) -> bool:
    if not inspector.has_table("assets") or not inspector.has_table("wishes"):
        return False
    return any(
        fk.get("constrained_columns") == ["from_wish_id"]
        and fk.get("referred_table") == "wishes"
        and fk.get("referred_columns") == ["id"]
        for fk in inspector.get_foreign_keys("assets")
    )


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not _has_fk(inspector):
        if bind.dialect.name == "sqlite":
            with op.batch_alter_table("assets") as batch_op:
                batch_op.create_foreign_key(
                    FK_NAME,
                    "wishes",
                    ["from_wish_id"],
                    ["id"],
                    ondelete="SET NULL",
                )
        else:
            op.create_foreign_key(
                FK_NAME,
                "assets",
                "wishes",
                ["from_wish_id"],
                ["id"],
                ondelete="SET NULL",
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if _has_fk(inspector):
        if bind.dialect.name == "sqlite":
            with op.batch_alter_table("assets") as batch_op:
                batch_op.drop_constraint(FK_NAME, type_="foreignkey")
        else:
            op.drop_constraint(FK_NAME, "assets", type_="foreignkey")
