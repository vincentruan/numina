"""Service helpers for per-family scheduled tasks."""

from sqlalchemy.orm import Session

from apps.backend.app.errors import AppError, ErrorCode
from packages.core.cron import compute_next_run_at, is_valid_cron
from packages.core.scheduled_tasks import SYSTEM_SCHEDULED_TASK_DEFAULTS
from packages.db.models.scheduled_task import ScheduledTask


def validate_cron_expression(expression: str) -> tuple[str, object]:
    """Validate a 5-field cron expression and compute its next UTC run time."""
    normalized = expression.strip()
    if not is_valid_cron(normalized):
        raise AppError(ErrorCode.SCHEDULED_TASK_CRON_INVALID)
    try:
        return normalized, compute_next_run_at(normalized)
    except (ValueError, KeyError):
        raise AppError(ErrorCode.SCHEDULED_TASK_CRON_INVALID) from None


def create_default_tasks_if_missing(db: Session, *, family_id: int) -> None:
    """Seed system-default scheduled tasks for a family that has none.

    The caller owns commit/rollback. Existing tasks mean the family has already
    entered the customizable state, so a later delete-all stays intentional.
    """
    has_any = (
        db.query(ScheduledTask.id).filter(ScheduledTask.family_id == family_id).first()
    )
    if has_any is not None:
        return

    for skill_id, config in SYSTEM_SCHEDULED_TASK_DEFAULTS.items():
        cron_expression, next_run_at = validate_cron_expression(
            config["cron_expression"]
        )
        db.add(
            ScheduledTask(
                family_id=family_id,
                skill_id=skill_id,
                cron_expression=cron_expression,
                is_enabled=config["is_enabled"],
                is_default=True,
                next_run_at=next_run_at,
            )
        )


# Default cron for the email statement import's periodic run.
STATEMENT_IMPORT_SCHEDULED_SKILL = "statement-import"
STATEMENT_IMPORT_DEFAULT_CRON = "0 9 * * *"


def ensure_statement_import_task(
    db: Session, *, family_id: int, enabled: bool
) -> ScheduledTask | None:
    """Create/enable or disable the family's periodic statement-import task.

    Called when the owner toggles the statement-import preference: opting in
    schedules the periodic run (when the consent lease and preference gates
    both pass), opting out disables it. An existing task is never recreated,
    so a user-customized cron is preserved.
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
        cron_expression, next_run_at = validate_cron_expression(
            STATEMENT_IMPORT_DEFAULT_CRON
        )
        task = ScheduledTask(
            family_id=family_id,
            skill_id=STATEMENT_IMPORT_SCHEDULED_SKILL,
            cron_expression=cron_expression,
            is_enabled=True,
            is_default=True,
            next_run_at=next_run_at,
        )
        db.add(task)
    else:
        if not task.is_enabled:
            task.next_run_at = compute_next_run_at(task.cron_expression)
        task.is_enabled = True
    return task
