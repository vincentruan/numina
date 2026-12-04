"""Progress service — state machine + spaced repetition for learning progress."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func as sa_func
from sqlalchemy.orm import Session

from apps.backend.app.errors import AppError, ErrorCode
from packages.core.logging import get_logger
from packages.db.models.child_economy.coin_transaction import CoinTransaction
from packages.db.models.learning.progress import LearningProgress
from packages.db.models.learning.session import (
    LearningAssessmentAttempt,
    LearningSession,
)
from packages.db.models.learning.topic import LearningDependency, LearningTopic

logger = get_logger(__name__)

# Auto-pass thresholds for AI assessment dual-track
AUTO_PASS_THRESHOLD = 0.8
CONSECUTIVE_OVERRIDE_LIMIT = 5
SHORT_SESSION_SECONDS = 180  # 3 minutes


@dataclass
class AutoPassResult:
    should_auto_pass: bool
    reason: str  # "score_above_threshold", "score_below_threshold", "ai_paused", "no_score"
    needs_attention: bool = False  # True for short sessions

# Age group ordering for difficulty comparison
AGE_GROUP_ORDER = {"low": 0, "mid": 1, "high": 2}

VALID_TRANSITIONS = {
    "locked": {"available"},
    "available": {"learning"},
    "learning": {"assessing", "parent_review"},
    "assessing": {"mastered", "review", "parent_review"},
    "parent_review": {"mastered", "learning"},
    "mastered": {"review", "learning"},  # review via expiry; learning for re-study
    "review": {"learning"},              # fail -> re-learn; pass handled via assessing
}


def check_auto_pass(
    db: Session,
    score: float | None,
    child_id: int,
    ai_paused: bool = False,
    duration_seconds: int | None = None,
) -> AutoPassResult:
    """Determine whether an AI assessment score should auto-pass to mastered.

    Returns an AutoPassResult indicating whether to auto-pass, the reason,
    and whether the result needs parent attention (short sessions).
    """
    if score is None:
        return AutoPassResult(should_auto_pass=False, reason="no_score")
    if ai_paused:
        return AutoPassResult(should_auto_pass=False, reason="ai_paused")
    if score >= AUTO_PASS_THRESHOLD:
        needs_attention = (
            duration_seconds is not None and duration_seconds < SHORT_SESSION_SECONDS
        )
        return AutoPassResult(
            should_auto_pass=True,
            reason="score_above_threshold",
            needs_attention=needs_attention,
        )
    return AutoPassResult(should_auto_pass=False, reason="score_below_threshold")


def _increment_consecutive_override_counter(db: Session, child_id: int) -> None:
    """Increment the consecutive AI override counter on the child's stats."""
    from apps.backend.app.services.learning.stats_service import get_or_create_stats
    from packages.db.models.user import User

    child_user = db.query(User).filter(User.id == child_id).first()
    if not child_user:
        logger.warning("_increment_consecutive_override_counter: child %s not found", child_id)
        return
    stats = get_or_create_stats(db, child_id, child_user.family_id)
    stats.consecutive_ai_overrides = (stats.consecutive_ai_overrides or 0) + 1
    db.flush()


def is_ai_auto_pass_paused(db: Session, child_id: int) -> bool:
    """Check whether AI auto-pass is paused due to consecutive parent overrides."""
    from apps.backend.app.services.learning.stats_service import get_or_create_stats
    from packages.db.models.user import User

    child_user = db.query(User).filter(User.id == child_id).first()
    if not child_user:
        logger.warning("is_ai_auto_pass_paused: child %s not found", child_id)
        return False
    stats = get_or_create_stats(db, child_id, child_user.family_id)
    return (stats.consecutive_ai_overrides or 0) >= CONSECUTIVE_OVERRIDE_LIMIT


def get_consecutive_override_count(db: Session, child_id: int) -> int:
    """Get the current consecutive AI override count for a child."""
    from apps.backend.app.services.learning.stats_service import get_or_create_stats
    from packages.db.models.user import User

    child_user = db.query(User).filter(User.id == child_id).first()
    if not child_user:
        return 0
    stats = get_or_create_stats(db, child_id, child_user.family_id)
    return stats.consecutive_ai_overrides or 0


def override_review(
    db: Session,
    progress_id: int,
    parent_id: int,
    new_decision: str,
    reason: str | None = None,
) -> LearningProgress:
    """Parent overrides AI assessment decision.

    ``new_decision`` is the target mastery_level (``"mastered"`` or ``"learning"``).
    Records override metadata and increments the consecutive override counter.
    """
    progress = (
        db.query(LearningProgress).filter(LearningProgress.id == progress_id).first()
    )
    if not progress:
        raise AppError(ErrorCode.LEARNING_PROGRESS_NOT_FOUND)

    # Validate the transition
    validate_transition(progress.mastery_level, new_decision)

    # Record override metadata
    progress.overridden_by = parent_id
    progress.overridden_at = datetime.now(UTC)
    progress.override_reason = reason

    if new_decision == "mastered":
        # Use transition_to_mastered for full side-effects:
        # SM-2 bookkeeping (stability, ease_factor, next_review_at),
        # first_mastered_at, and dependent topic unlock.
        transition_to_mastered(
            db, progress, score=1.0, completed_via="parent_override"
        )
    else:
        progress.mastery_level = new_decision
    db.flush()

    _increment_consecutive_override_counter(db, progress.child_id)
    return progress


def _all_hard_prereqs_met(db: Session, child_id: int, topic_id: int) -> bool:
    """Check whether all hard prerequisites for a topic are mastered by the child."""
    hard_prereqs = (
        db.query(LearningDependency)
        .filter_by(topic_id=topic_id, strength="hard")
        .all()
    )
    if not hard_prereqs:
        return True
    return all(
        db.query(LearningProgress)
        .filter_by(
            child_id=child_id,
            topic_id=hp.prerequisite_id,
            mastery_level="mastered",
        )
        .first()
        is not None
        for hp in hard_prereqs
    )


def get_or_create_progress(db: Session, child_id: int, topic_id: int) -> LearningProgress:
    """Get existing progress or create new one with initial state based on prerequisites.

    Initial state is "available" if all hard prerequisites are mastered, else "locked".
    """
    existing = (
        db.query(LearningProgress)
        .filter_by(child_id=child_id, topic_id=topic_id)
        .first()
    )
    if existing:
        return existing

    initial_level = "available" if _all_hard_prereqs_met(db, child_id, topic_id) else "locked"
    progress = LearningProgress(
        child_id=child_id,
        topic_id=topic_id,
        mastery_level=initial_level,
    )
    db.add(progress)
    db.flush()
    return progress


def can_start_learning(progress: LearningProgress) -> bool:
    """Check if a topic can be started (is available or already learning)."""
    return progress.mastery_level in ("available", "learning")


def transition_to_learning(db: Session, progress: LearningProgress) -> LearningProgress:
    """Transition progress to 'learning' state."""
    validate_transition(progress.mastery_level, "learning")
    progress.mastery_level = "learning"
    progress.last_practice_at = datetime.now(UTC)
    db.flush()
    return progress


def compute_sm2_quality(score: float) -> int:
    """Convert practice session score (0.0-1.0) to SM-2 quality (0-5).

    0-2: blackout/failure, 3: correct with difficulty, 4-5: easy/perfect.
    """
    if score >= 0.95:
        return 5
    elif score >= 0.8:
        return 4
    elif score >= 0.6:
        return 3
    elif score >= 0.3:
        return 2
    else:
        return 1


def compute_next_review(progress: LearningProgress) -> datetime:
    """Compute next review date using enhanced SM-2 with ease_factor.

    Classic SM-2 interval recursion:
    - I₁ = 1 day, I₂ = 6 days
    - Iₙ = Iₙ₋₁ × ease_factor (when quality >= 3)
    - quality < 3: reset interval to 1, don't update ease_factor
    - ease_factor' = ease_factor + 0.1 - (5-q)(0.08 + (5-q)*0.02)
    - ease_factor minimum: 1.3
    """
    ease = progress.ease_factor or 2.5
    stability = progress.stability or 1.0

    # Use stability as a proxy for current interval number
    # stability tracks the "repetition depth" — higher = further along
    if stability <= 1.0:
        interval_days = 1
    elif stability <= 2.0:
        interval_days = 6
    else:
        # Iₙ = Iₙ₋₁ × ease_factor, approximated via stability exponent.
        # Cap at one year: an unbounded exponent can exceed
        # datetime.timedelta's C-int range after repeated mastery transitions.
        exponential_days = 6 * (ease ** min(stability - 2, 100))
        interval_days = min(365, max(1, int(exponential_days)))

    return datetime.now(UTC) + timedelta(days=interval_days)


def update_stability(progress: LearningProgress, score: float) -> float:
    """Backward-compatible stability update (used by mcp_session and transition_to_mastered).

    Delegates to the SM-2 rules internally.
    """
    quality = compute_sm2_quality(score)
    current = progress.stability or 1.0
    ease = progress.ease_factor or 2.5

    if quality >= 3:
        # Advance using ease_factor
        if current <= 1.0:
            return 2.0
        elif current <= 2.0:
            return 3.0
        else:
            return min(current * ease, 30.0)
    else:
        return max(current * 0.6, 1.0)


def update_sm2_after_session(progress: LearningProgress, score: float) -> None:
    """Update ease_factor and stability after a practice session.

    Applies classic SM-2 update rules:
    - quality >= 3: advance interval, update ease_factor
    - quality < 3: reset interval to 1, don't change ease_factor
    """
    quality = compute_sm2_quality(score)
    current_ease = progress.ease_factor or 2.5

    if quality >= 3:
        # Update ease_factor
        diff = 5 - quality
        progress.ease_factor = max(1.3, current_ease + 0.1 - diff * (0.08 + diff * 0.02))
        # Advance stability (acts as repetition counter)
        progress.stability = (progress.stability or 1.0) + 1
        # Advance consecutive review passes (#32)
        progress.consecutive_review_passes = (progress.consecutive_review_passes or 0) + 1
    else:
        # Reset: interval goes back to 1, ease_factor unchanged
        progress.stability = 1.0
        # Reset consecutive review passes on failure (#32)
        progress.consecutive_review_passes = 0


def transition_to_mastered(
    db: Session,
    progress: LearningProgress,
    score: float,
    completed_via: str,
) -> LearningProgress:
    """Transition progress to 'mastered' state and update stability/review schedule."""
    validate_transition(progress.mastery_level, "mastered")
    if completed_via not in ("ai_assessment", "parent_approval", "practice_session", "parent_override", "teaching"):
        raise ValueError(f"Invalid completed_via: {completed_via}")
    now = datetime.now(UTC)
    progress.mastery_level = "mastered"
    progress.mastery_score = score
    progress.completed_via = completed_via
    if not progress.first_mastered_at:
        progress.first_mastered_at = now
    progress.stability = update_stability(progress, score)
    # Update ease_factor too — update_stability only advances stability, so
    # without this the ease stays at default 2.5 after mastery transitions.
    quality = compute_sm2_quality(score)
    if quality >= 3:
        current_ease = progress.ease_factor or 2.5
        diff = 5 - quality
        progress.ease_factor = max(1.3, current_ease + 0.1 - diff * (0.08 + diff * 0.02))
    progress.next_review_at = compute_next_review(progress)
    db.flush()
    return progress


def apply_teach_back_success(
    db: Session,
    progress: LearningProgress,
    session_id: int | None = None,
) -> LearningProgress:
    """Apply teach-back success effects to an already-mastered progress row.

    - Updates ``completed_via`` to ``'teaching'`` (most recent completion mechanism).
    - Multiplies ``stability`` by 1.5× (capped at 30.0).
    - Recomputes ``next_review_at`` with explicit 180-day cap (prevents
      ``compute_next_review`` from producing century-scale intervals).
    - Increments ``consecutive_review_passes`` (the "牢固掌握" counter).
    - Creates a ``LearningAssessmentAttempt(assessment_type='teach_back')``
      history record.
    """
    from datetime import timedelta

    from packages.db.models.learning.session import LearningAssessmentAttempt

    now = datetime.now(UTC)

    # Update completed_via — teaching is now the most recent mastery mechanism
    progress.completed_via = "teaching"

    # Stability multiplier: 1.5× capped at 30.0 (matches update_stability cap)
    current_stability = progress.stability or 1.0
    progress.stability = min(current_stability * 1.5, 30.0)

    # Recompute next_review_at with explicit 180-day cap. compute_next_review
    # can overflow on very large stability (ease ** (stability-2)), so compute
    # the cap first and guard the interval computation.
    cap = now + timedelta(days=180)
    try:
        computed_next = compute_next_review(progress)
    except (OverflowError, ValueError):
        computed_next = cap
    progress.next_review_at = min(computed_next, cap)

    # Increment consecutive review passes
    progress.consecutive_review_passes = (progress.consecutive_review_passes or 0) + 1

    # Update last_practice_at
    progress.last_practice_at = now

    # Create history record
    attempt = LearningAssessmentAttempt(
        child_id=progress.child_id,
        topic_id=progress.topic_id,
        session_id=session_id,
        assessment_type="teach_back",
        score=1.0,  # teach-back success = perfect score
        passed=True,
    )
    db.add(attempt)

    db.flush()
    return progress


def apply_teach_back_rewards(
    db: Session,
    child_id: int,
    family_id: int,
    topic_id: int,
    session_id: int | None = None,
) -> dict:
    """Award XP, coins, and check milestones for a successful teach-back.

    Returns dict with ``xp_awarded``, ``coins_awarded``, ``milestone`` keys.
    """
    from packages.db.models.learning.topic import LearningTopic

    result: dict = {
        "xp_awarded": 0,
        "coins_awarded": 0,
        "milestone": None,
    }

    # Resolve topic name for narrative
    topic = db.query(LearningTopic).filter(LearningTopic.id == topic_id).first()
    topic_label = (topic.name_zh or topic.name or "learning") if topic else "learning"

    # Award XP (25 for teach-back — highest tier)
    try:
        from apps.backend.app.services.learning import stats_service

        xp_result = stats_service.award_xp(db, child_id, family_id, 25)
        result["xp_awarded"] = xp_result.get("xp_awarded", 0)
    except Exception:
        logger.warning("Teach-back XP award failed", exc_info=True)

    # Award coins (20 for teach-back, ref_id = attempt id for uniqueness)
    try:
        from packages.db.models.learning.session import LearningAssessmentAttempt

        # Find the teach_back attempt for this session (scoped to the current
        # session to avoid collisions across sessions on the same topic —
        # #11 review fix).
        attempt_query = (
            db.query(LearningAssessmentAttempt)
            .filter(
                LearningAssessmentAttempt.child_id == child_id,
                LearningAssessmentAttempt.topic_id == topic_id,
                LearningAssessmentAttempt.assessment_type == "teach_back",
                LearningAssessmentAttempt.passed == True,  # noqa: E712
            )
        )
        if session_id is not None:
            attempt_query = attempt_query.filter(
                LearningAssessmentAttempt.session_id == session_id
            )
        attempt = attempt_query.order_by(LearningAssessmentAttempt.created_at.desc()).first()
        if attempt:
            txn = CoinTransaction(
                family_id=family_id,
                child_user_id=child_id,
                amount=20,
                transaction_type="learning_earn",
                ref_id=attempt.id,
                narrative=f"教你学会啦：{topic_label}",
                narrative_emoji="🎓",
            )
            db.add(txn)
            result["coins_awarded"] = 20
    except Exception:
        logger.warning("Teach-back coin award failed", exc_info=True)
        # Roll back the partial coin add so the outer session stays usable
        # for the next commit (#11 review fix).
        db.rollback()

    # Check milestones (first_teach_back) via unified path (#33/#45)
    try:
        from apps.backend.app.services.milestones import check_and_record_milestones

        milestone = check_and_record_milestones(
            db, child_id, family_id,
            {"teach_back_session_id": session_id, "topic_id": topic_id},
        )
        result["milestone"] = milestone
    except Exception:
        logger.warning("Teach-back milestone check failed", exc_info=True)

    db.flush()
    return result


def recheck_prerequisites(
    db: Session, child_id: int, topic_id: int
) -> LearningProgress:
    """Re-evaluate hard prerequisites for a locked topic; unlock if all met.

    Returns the updated progress (may still be "locked" if prerequisites unmet).
    """
    progress = (
        db.query(LearningProgress)
        .filter_by(child_id=child_id, topic_id=topic_id)
        .first()
    )
    if progress is None or progress.mastery_level != "locked":
        return progress  # type: ignore[return-value]

    if _all_hard_prereqs_met(db, child_id, topic_id):
        progress.mastery_level = "available"
        db.flush()
    return progress


def unlock_dependent_topics(
    db: Session, child_id: int, mastered_topic_id: int
) -> list[LearningProgress]:
    """Unlock all topics that have `mastered_topic_id` as a hard prerequisite.

    Returns the list of newly-unlocked progress records.
    """
    dependent_ids = [
        row.topic_id
        for row in db.query(LearningDependency.topic_id)
        .filter_by(prerequisite_id=mastered_topic_id, strength="hard")
        .all()
    ]
    unlocked: list[LearningProgress] = []
    for dep_topic_id in dependent_ids:
        p = recheck_prerequisites(db, child_id, dep_topic_id)
        if p is not None and p.mastery_level == "available":
            unlocked.append(p)
    return unlocked


def validate_transition(from_level: str, to_level: str) -> None:
    """Validate that a state transition is allowed."""
    if to_level not in VALID_TRANSITIONS.get(from_level, set()):
        raise AppError(ErrorCode.LEARNING_INVALID_STATE_TRANSITION)


def get_child_progress_overview(db: Session, child_id: int) -> dict:
    """Get counts of topics per mastery level for a child."""
    rows = (
        db.query(
            LearningProgress.mastery_level,
            sa_func.count(LearningProgress.id).label("cnt"),
        )
        .filter_by(child_id=child_id)
        .group_by(LearningProgress.mastery_level)
        .all()
    )
    counts = {r.mastery_level: r.cnt for r in rows}
    return {
        "mastered": counts.get("mastered", 0),
        "learning": counts.get("learning", 0),
        "available": counts.get("available", 0),
        "locked": counts.get("locked", 0),
        "review": counts.get("review", 0),
        "assessing": counts.get("assessing", 0),
        "parent_review": counts.get("parent_review", 0),
    }


REWARD_COINS = 10


def approve_parent_review(
    db: Session,
    progress: LearningProgress,
    family_id: int,
) -> LearningProgress:
    """Approve a parent_review → mastered transition with full side-effects.

    Performs atomic CAS, updates stability, unlocks dependents,
    creates coin reward + assessment attempt.
    """
    # Atomic CAS: only transition if currently in parent_review
    result = db.execute(
        LearningProgress.__table__.update()
        .where(
            LearningProgress.id == progress.id,
            LearningProgress.mastery_level == "parent_review",
        )
        .values(mastery_level="mastered", completed_via="parent_approval")
    )
    if result.rowcount == 0:
        raise AppError(ErrorCode.LEARNING_INVALID_STATE_TRANSITION)

    db.refresh(progress)

    # Reset consecutive AI override counter — a normal parent approval
    # breaks the override streak
    from apps.backend.app.services.learning.stats_service import get_or_create_stats

    stats_row = get_or_create_stats(db, progress.child_id, family_id)
    stats_row.consecutive_ai_overrides = 0

    # Update spaced-repetition bookkeeping
    now = datetime.now(UTC)
    if not progress.first_mastered_at:
        progress.first_mastered_at = now
    progress.mastery_score = progress.mastery_score or 1.0
    progress.stability = update_stability(progress, progress.mastery_score)
    progress.next_review_at = compute_next_review(progress)

    # Unlock dependent topics
    unlock_dependent_topics(db, progress.child_id, progress.topic_id)

    # Resolve topic name for narrative (prefer localized name)
    topic = db.query(LearningTopic).filter(LearningTopic.id == progress.topic_id).first()
    topic_label = (topic.name_zh or topic.name or "learning") if topic else "learning"

    # Create assessment attempt record
    attempt = LearningAssessmentAttempt(
        child_id=progress.child_id,
        topic_id=progress.topic_id,
        assessment_type="parent_approval",
        score=progress.mastery_score,
        passed=True,
    )
    db.add(attempt)

    # Create coin reward transaction
    txn = CoinTransaction(
        family_id=family_id,
        child_user_id=progress.child_id,
        amount=REWARD_COINS,
        transaction_type="learning_earn",
        narrative=f"掌握知识点：{topic_label}",
        narrative_emoji="🌟",
    )
    db.add(txn)
    db.flush()

    # Link coin transaction to attempt for idempotency
    txn.ref_id = attempt.id

    # Advance any active learning path that includes this topic
    from apps.backend.app.services.learning import path_service

    try:
        path_service.try_advance_path_for_topic(
            db, progress.child_id, family_id, progress.topic_id
        )
    except Exception as e:
        logger.warning(
            "Path advancement failed on parent review for topic %s: %s",
            progress.topic_id,
            e,
        )

    # Award XP for mastery
    from apps.backend.app.services.learning import stats_service

    try:
        stats_service.award_xp(db, progress.child_id, family_id, xp_amount=20)
    except Exception:
        logger.warning('XP award failed on parent review for child %s', progress.child_id, exc_info=True)

    db.commit()
    return progress


def aggregate_study_minutes(db: Session, child_id: int) -> dict[str, int]:
    """Return total and today study minutes for a child in a single query.

    Excludes sessions with ended_at=None (still in progress).
    Returns 0 for both fields when no matching sessions exist.
    """
    from sqlalchemy import case

    today_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)

    total_seconds, today_seconds = (
        db.query(
            sa_func.coalesce(sa_func.sum(LearningSession.duration_seconds), 0),
            sa_func.coalesce(
                sa_func.sum(
                    case(
                        (LearningSession.ended_at >= today_start, LearningSession.duration_seconds),
                        else_=0,
                    )
                ),
                0,
            ),
        )
        .filter(
            LearningSession.child_id == child_id,
            LearningSession.ended_at.isnot(None),
        )
        .one()
    )

    return {
        "total_study_minutes": int(total_seconds) // 60,
        "today_study_minutes": int(today_seconds) // 60,
    }


STREAK_THRESHOLD = 3


def check_consecutive_failures(db: Session, child_id: int, topic_id: int) -> int:
    """Count consecutive failed assessments for a child on a specific topic.

    Walks backward from the most recent attempt. Stops at the first pass
    or beginning of attempts.

    Returns:
        Number of consecutive failures (0 if last attempt passed or no attempts).
    """
    attempts = (
        db.query(LearningAssessmentAttempt)
        .filter_by(child_id=child_id, topic_id=topic_id)
        .order_by(LearningAssessmentAttempt.created_at.desc())
        .all()
    )
    streak = 0
    for attempt in attempts:
        if not attempt.passed:
            streak += 1
        else:
            break
    return streak


def resolve_streak_reminder_on_pass(
    db: Session, child_id: int, topic_id: int,
) -> int:
    """Resolve active streak reminders when a pass breaks the failure streak.

    This allows future failure streaks to trigger new notifications
    instead of being suppressed by the old active reminder.

    Returns:
        Number of reminders resolved.
    """
    from packages.db.models.reminder import Reminder

    now = datetime.now(UTC)
    updated = (
        db.query(Reminder)
        .filter_by(
            reminder_type="learning_streak_3_failures",
            status="active",
            child_id=child_id,
            topic_id=topic_id,
        )
        .update({
            Reminder.status: "resolved",
            Reminder.resolved_at: now,
        })
    )
    if updated:
        db.flush()
    return updated


def check_and_notify_streak(db: Session, child_id: int, topic_id: int) -> int:
    """Check consecutive failure streak and dispatch notification at threshold.

    Shared helper used by both ``record_failed_assessment`` and the production
    path in ``mcp_session.py``. Returns the current streak count.
    """
    streak = check_consecutive_failures(db, child_id, topic_id)
    if streak == STREAK_THRESHOLD:
        from apps.backend.app.services.notification.dispatcher import (
            notify_learning_streak_3_failures,
        )
        notify_learning_streak_3_failures(db, child_id=child_id, topic_id=topic_id)
    return streak


def record_failed_assessment(
    db: Session,
    child_id: int,
    topic_id: int,
    session_id: int | None,
    score: float | None,
) -> int:
    """Record a failed assessment attempt and check for streak notification.

    Creates a LearningAssessmentAttempt with passed=False, then delegates
    to ``check_and_notify_streak`` for streak detection.

    Returns:
        Current consecutive failure count.
    """
    attempt = LearningAssessmentAttempt(
        child_id=child_id,
        topic_id=topic_id,
        session_id=session_id,
        assessment_type="ai",
        score=score,
        passed=False,
    )
    db.add(attempt)
    db.flush()

    return check_and_notify_streak(db, child_id, topic_id)


def find_recommended_topic(
    db: Session,
    child_id: int,
    source_taxonomy: str | None = None,
) -> LearningTopic | None:
    """Find a locked topic whose hard prereqs are all met — recommended next.

    Returns the first such topic sorted by topic_id (stable ordering),
    or None if no locked topics qualify.
    """
    locked_q = (
        db.query(LearningProgress)
        .filter(
            LearningProgress.child_id == child_id,
            LearningProgress.mastery_level == "locked",
        )
    )
    locked_progresses = locked_q.all()
    for lp in sorted(locked_progresses, key=lambda p: p.topic_id):
        if _all_hard_prereqs_met(db, child_id, lp.topic_id):
            q = db.query(LearningTopic).filter(LearningTopic.id == lp.topic_id)
            if source_taxonomy:
                q = q.filter(LearningTopic.source_taxonomy == source_taxonomy)
            return q.first()
    return None


def _compute_age(birthday: date) -> int:
    """Compute age from birthday."""
    today = date.today()
    return today.year - birthday.year - (
        (today.month, today.day) < (birthday.month, birthday.day)
    )


def _age_to_group(age: int) -> str:
    """Map age to age_group: low (<=7), mid (8-10), high (>=11)."""
    if age <= 7:
        return "low"
    elif age <= 10:
        return "mid"
    return "high"


def find_age_appropriate_topic(
    db: Session,
    child_id: int,
    subject: str,
    source_taxonomy: str | None = None,
) -> LearningTopic | None:
    """Find a topic in the same subject matching the child's age group.

    Returns a topic where progress is 'available' or 'learning' (not locked/mastered).
    Falls back to any non-deprecated topic in the subject at child's level.
    """
    from packages.db.models.user import User

    child = db.query(User).filter(User.id == child_id).first()
    if not child or not child.birthday:
        return None

    age = _compute_age(child.birthday)
    child_age_group = _age_to_group(age)

    # Find available/learning topics in same subject and age group
    candidate_q = (
        db.query(LearningTopic)
        .join(
            LearningProgress,
            (LearningProgress.topic_id == LearningTopic.id)
            & (LearningProgress.child_id == child_id),
        )
        .filter(
            LearningTopic.subject == subject,
            LearningTopic.age_group == child_age_group,
            LearningTopic.deprecated.is_(False),
            LearningProgress.mastery_level.in_(["available", "learning"]),
        )
    )
    if source_taxonomy:
        candidate_q = candidate_q.filter(
            LearningTopic.source_taxonomy == source_taxonomy
        )
    candidate = candidate_q.order_by(LearningTopic.centrality.desc()).first()

    if not candidate:
        # Fallback: any non-deprecated topic in the subject at child's level
        fallback_q = db.query(LearningTopic).filter(
            LearningTopic.subject == subject,
            LearningTopic.age_group == child_age_group,
            LearningTopic.deprecated.is_(False),
        )
        if source_taxonomy:
            fallback_q = fallback_q.filter(
                LearningTopic.source_taxonomy == source_taxonomy
            )
        candidate = fallback_q.order_by(LearningTopic.centrality.desc()).first()

    return candidate


def get_unmet_prerequisites(
    db: Session, topic_id: int, child_id: int
) -> list[LearningTopic]:
    """Return prerequisite topics that the child has NOT mastered."""
    prereq_ids = (
        db.query(LearningDependency.prerequisite_id)
        .filter(LearningDependency.topic_id == topic_id)
        .subquery()
    )

    mastered_topic_ids = (
        db.query(LearningProgress.topic_id)
        .filter(
            LearningProgress.child_id == child_id,
            LearningProgress.mastery_level == "mastered",
        )
        .subquery()
    )

    unmet = (
        db.query(LearningTopic)
        .filter(
            LearningTopic.id.in_(db.query(prereq_ids)),
            ~LearningTopic.id.in_(db.query(mastered_topic_ids)),
        )
        .all()
    )

    return list(unmet)
