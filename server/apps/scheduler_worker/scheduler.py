"""APScheduler setup for scheduler_worker.

Registers all 7 jobs with their schedules. Uses AsyncIOScheduler
so async jobs (file_sync_job) run natively in the event loop.
"""

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from packages.core.logging import get_logger
from packages.core.settings import settings

logger = get_logger(__name__)

scheduler = AsyncIOScheduler()


def setup_all_jobs() -> None:
    """Register all scheduled jobs."""
    from apps.scheduler_worker.jobs import (
        audit_log_purge_job,
        auto_report_job,
        bkt_calibration_job,
        consent_lease_expire_job,
        device_session_cleanup_job,
        empirical_difficulty_job,
        family_backup_job,
        fetch_rates_job,
        file_sync_job,
        literacy_report_weekly_job,
        mcp_anomaly_scan_job,
        notification_digest_job,
        reminder_job,
        revoked_token_cleanup_job,
        scheduled_task_poll_job,
        snapshot_job,
        travel_transition_job,
    )

    # Job 1: Exchange rate — every 2h from 08:00-22:00, 15-min jitter
    scheduler.add_job(
        fetch_rates_job,
        trigger="cron",
        hour="8,10,12,14,16,18,20,22",
        jitter=15 * 60,
        id="exchange_rate",
        name="fetch_rates_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("汇率定时任务已配置 (Cron: hour='8,10,12,14,16,18,20,22', jitter=900s)")

    # Job 2: File sync — every FILE_SYNC_INTERVAL_MINUTES minutes
    scheduler.add_job(
        file_sync_job,
        trigger="interval",
        minutes=settings.FILE_SYNC_INTERVAL_MINUTES,
        id="file_sync",
        name="file_sync_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("文件同步任务已配置（每 %s 分钟）", settings.FILE_SYNC_INTERVAL_MINUTES)

    # Job 3: Audit log purge — daily at 03:00
    scheduler.add_job(
        audit_log_purge_job,
        trigger="cron",
        hour=3,
        minute=0,
        id="audit_log_purge",
        name="audit_log_purge_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("审计日志清理任务已配置（每日 03:00）")

    # Job 3b: MCP anomaly scan — every 5 minutes
    scheduler.add_job(
        mcp_anomaly_scan_job,
        trigger="interval",
        minutes=5,
        id="mcp_anomaly_scan",
        name="mcp_anomaly_scan_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("MCP 异常检测任务已配置（每 5 分钟）")

    # Job 4: Revoked token cleanup — hourly at :30
    scheduler.add_job(
        revoked_token_cleanup_job,
        trigger="cron",
        minute=30,
        id="revoked_token_cleanup",
        name="revoked_token_cleanup_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("撤销令牌清理任务已配置（每小时 :30）")

    # Job 5: Device session cleanup — hourly at :15
    scheduler.add_job(
        device_session_cleanup_job,
        trigger="cron",
        minute=15,
        id="device_session_cleanup",
        name="device_session_cleanup_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("设备会话清理任务已配置（每小时 :15）")

    # Job 6: Reminder checks — daily at 09:20
    scheduler.add_job(
        reminder_job,
        trigger="cron",
        hour=9,
        minute=20,
        id="reminder_daily",
        name="reminder_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("智能提醒定时任务已配置（每日 09:20）")

    # Job 7: Daily snapshot — daily at 00:05
    scheduler.add_job(
        snapshot_job,
        trigger="cron",
        hour=0,
        minute=5,
        id="snapshot_daily",
        name="snapshot_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("快照定时任务已配置（每日 00:05）")

    # Job 10: Daily notification digest — every 5 minutes, per-channel
    # digest_time filtering happens inside the job (see _in_digest_window).
    scheduler.add_job(
        notification_digest_job,
        trigger="cron",
        minute="*/5",
        id="notification_digest",
        name="notification_digest_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("通知摘要定时任务已配置（每 5 分钟，按渠道 digest_time 过滤）")

    # Job 11: Travel trip auto-transitions — daily at 06:00
    scheduler.add_job(
        travel_transition_job,
        trigger="cron",
        hour=6,
        minute=0,
        id="travel_transition",
        name="travel_transition_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("行程状态自动转换任务已配置（每日 06:00）")

    # Job 12: Family data backup — daily at 02:30
    #
    # A cron trigger rather than an interval: APScheduler keeps jobs in memory,
    # so an interval trigger's first fire is one full interval after startup and
    # any redeploy restarts that countdown. A backup that needs 24h of uptime to
    # ever run is a backup that never runs.
    scheduler.add_job(
        family_backup_job,
        trigger="cron",
        hour=settings.BACKUP_HOUR,
        minute=30,
        id="family_backup",
        name="family_backup_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("家庭数据备份任务已配置（每日 %s:30）", settings.BACKUP_HOUR)

    # Job 13: Scheduled task polling — every 60 seconds
    scheduler.add_job(
        scheduled_task_poll_job,
        trigger="interval",
        seconds=60,
        id="scheduled_task_poll",
        name="scheduled_task_poll_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("定时任务轮询已配置（每 60 秒）")

    # Job 14: Empirical difficulty calculation — daily at 04:00
    scheduler.add_job(
        empirical_difficulty_job,
        trigger="cron",
        hour=4,
        minute=0,
        id="empirical_difficulty_daily",
        name="empirical_difficulty_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("经验难度计算任务已配置（每日 04:00）")

    # Job 15: Per-Skill BKT parameter calibration — weekly on Sunday at 03:00
    scheduler.add_job(
        bkt_calibration_job,
        trigger="cron",
        day_of_week="sun",
        hour=3,
        minute=0,
        id="bkt_calibration_weekly",
        name="bkt_calibration_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("BKT参数校准任务已配置（每周日 03:00）")

    import os

    # Job 16: Consent lease expiry — daily at 03:30 (off the audit-purge slot).
    # Lapsed leases stop passing the gate and have their wrapped keys shredded.
    scheduler.add_job(
        consent_lease_expire_job,
        trigger="cron",
        hour=3,
        minute=30,
        id="consent_lease_expire",
        name="consent_lease_expire_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    logger.info("同意租约到期任务已配置（每日 03:30）")

    # Legacy APScheduler report jobs (auto_report_job, literacy_report_weekly_job)
    # were superseded by the DB-driven scheduled_tasks system. The DB poll job
    # dispatches equivalent work with per-family granularity. Legacy jobs are
    # retained behind an opt-in env var for rollback only.
    enable_legacy = os.environ.get("ENABLE_LEGACY_REPORT_JOBS", "").lower() in (
        "true",
        "1",
        "yes",
    )

    if enable_legacy:
        # Job 8: Auto report generation — daily at 08:35
        scheduler.add_job(
            auto_report_job,
            trigger="cron",
            hour=8,
            minute=35,
            id="auto_report_daily",
            name="auto_report_job",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        logger.info("自动报告生成任务已配置（每日 08:35）")

        # Job 9: Weekly literacy report — Sunday at 02:00
        scheduler.add_job(
            literacy_report_weekly_job,
            trigger="cron",
            day_of_week="sun",
            hour=2,
            minute=0,
            id="literacy_report_weekly",
            name="literacy_report_weekly_job",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        logger.info("识字周报生成任务已配置（每周日 02:00）")
