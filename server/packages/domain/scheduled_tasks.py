"""Per-family scheduled-task domain helpers.

Lives in ``packages/domain`` so both the backend and the scheduler worker can
use it without an app → app / worker → app import. Callers own the Session
lifecycle and commit/rollback.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from packages.core.cron import compute_next_run_at
from packages.db.models.scheduled_task import ScheduledTask

# Default cron for the email statement import's periodic run.
STATEMENT_IMPORT_SCHEDULED_SKILL = "statement-import"
STATEMENT_IMPORT_DEFAULT_CRON = "0 9 * * *"


def ensure_statement_import_task(
    db: Session, *, family_id: int, enabled: bool
) -> ScheduledTask | None:
    """Create/enable or disable the family's periodic statement-import task.

    Called when the owner toggles the statement-import preference (or revokes
    / lets the consent lease expire): opting in schedules the periodic run
    (when the consent lease and preference gates both pass), opting out
    disables it. An existing task is never recreated, so a user-customized
    cron is preserved.
    """
    task = (
        db.query(ScheduledTask)
        .filter(
            ScheduledTask.family_id == family_id,
            ScheduledTask.skill_id == STATEMENT_IMPORT_SCHEDULED_SKILL,
        )
        .order_by(ScheduledTask.created_at.asc(), ScheduledTask.id.asc())
        .first()
    )
    if not enabled:
        if task is not None:
            task.is_enabled = False
        return task

    if task is None:
        task = ScheduledTask(
            family_id=family_id,
            skill_id=STATEMENT_IMPORT_SCHEDULED_SKILL,
            cron_expression=STATEMENT_IMPORT_DEFAULT_CRON,
            is_enabled=True,
            is_default=True,
            next_run_at=compute_next_run_at(STATEMENT_IMPORT_DEFAULT_CRON),
        )
        db.add(task)
    else:
        if not task.is_enabled:
            task.next_run_at = compute_next_run_at(task.cron_expression)
        task.is_enabled = True
    return task


__all__ = [
    "STATEMENT_IMPORT_DEFAULT_CRON",
    "STATEMENT_IMPORT_SCHEDULED_SKILL",
    "ensure_statement_import_task",
]
