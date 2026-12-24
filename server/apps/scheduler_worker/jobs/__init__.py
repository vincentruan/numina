"""scheduler_worker job registry.

Each job function is a plain callable (sync or async) that APScheduler invokes.
All jobs create their own SessionLocal() and close it in a finally block.
No module-level app.* imports — lazy imports inside job bodies only.
"""

import asyncio
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

from packages.core.logging import get_logger
from packages.core.settings import settings
from packages.db.session import SessionLocal

logger = get_logger(__name__)

# Retry budget for transient failures. A file that fails this many times is marked
# "failed" and only re-queued by the auto-recovery sweep below.
_MAX_SYNC_RETRIES = 3

# Sentinel retry_count for failures that can never succeed on retry (e.g. the file
# exceeds the backend's hard size limit). The auto-recovery sweep deliberately
# skips these so they are not retried forever every recovery window.
_PERMANENT_FAILURE_RETRY = 999


# ── Job 1: Exchange rate fetch ────────────────────────────────────────────────


def fetch_rates_job() -> None:
    """Fetch and store latest exchange rates from exchangerate-api.com."""
    from packages.db.exchange_rate_adapter import ExchangeRateAdapter

    db = SessionLocal()
    try:
        adapter = ExchangeRateAdapter()
        success = adapter.fetch_and_store_rates(db)
        if success:
            logger.info("定时汇率更新成功")
    except Exception:
        logger.exception("定时汇率更新失败")
    finally:
        db.close()


# ── Job 2: File sync ──────────────────────────────────────────────────────────


def _requeue_stale_failures(db, backend_id: int) -> int:
    """Re-queue transient sync failures that exhausted their retry budget.

    A file that failed three times is marked ``failed`` and, without this sweep,
    stays failed forever until a user manually calls POST /family/storage/sync.
    That means a transient outage (token rotation, network blip, temporary rate
    limit) permanently strands files with no operator-visible path forward.

    After ``FILE_SYNC_FAILED_RECOVERY_HOURS`` the row returns to ``pending`` with
    a fresh retry budget. Two classes of row are deliberately excluded:

    - ``retry_count >= _PERMANENT_FAILURE_RETRY``: failures that can never
      succeed on retry (file larger than the backend's hard limit). Re-queueing
      them would loop forever and burn API quota.
    - Rows updated more recently than the cutoff: they may still be settling.

    Returns the number of rows re-queued.
    """
    from packages.db.models.file_remote_location import FileRemoteLocation

    cutoff = datetime.now(UTC) - timedelta(
        hours=settings.FILE_SYNC_FAILED_RECOVERY_HOURS
    )
    recovered = (
        db.query(FileRemoteLocation)
        .filter_by(backend_id=backend_id)
        .filter(FileRemoteLocation.sync_status == "failed")
        .filter(FileRemoteLocation.retry_count >= _MAX_SYNC_RETRIES)
        .filter(FileRemoteLocation.retry_count < _PERMANENT_FAILURE_RETRY)
        .filter(FileRemoteLocation.updated_at < cutoff)
        .update(
            {
                FileRemoteLocation.sync_status: "pending",
                FileRemoteLocation.retry_count: 0,
            },
            synchronize_session="fetch",
        )
    )
    return int(recovered or 0)


async def file_sync_job() -> None:
    """Sync pending file_remote_locations to each family's remote backend."""
    from packages.db.models.cached_file import CachedFile
    from packages.db.models.file_remote_location import (
        FileRemoteLocation,
    )
    from packages.db.models.storage_backend import (
        StorageBackend as StorageBackendModel,
    )
    from packages.storage.base import (
        StorageError,
        StorageFileSizeError,
        StorageRateLimitError,
    )
    from packages.storage.config_crypto import decrypt_config
    from packages.storage.factory import get_backend_for_type

    db = SessionLocal()
    try:
        active_backends = db.query(StorageBackendModel).filter_by(is_active=True).all()
        if not active_backends:
            return

        # Path diagnostics: log the resolved upload dir once per run so that a
        # container path mismatch is immediately visible in the logs.
        upload_dir = Path(settings.UPLOAD_DIR).resolve()
        logger.info(
            "文件同步开始: %s 个活动后端, UPLOAD_DIR=%s (exists=%s)",
            len(active_backends),
            upload_dir,
            upload_dir.exists(),
        )

        for backend_row in active_backends:
            try:
                config = decrypt_config(backend_row.config)
                if config is None:
                    # CRITICAL, not WARNING: every file for this family is blocked
                    # until the encryption key is fixed. Previously this silently
                    # skipped and left files pending forever.
                    logger.critical(
                        "存储后端配置解密失败 (family_id=%s, backend_id=%s, type=%s)。"
                        "该家庭的所有文件同步将停滞 — 请检查 STORAGE_ENCRYPTION_KEY / "
                        "SECRET_KEY 是否与加密时一致。",
                        backend_row.family_id,
                        backend_row.id,
                        backend_row.backend_type,
                    )
                    continue

                backend = get_backend_for_type(backend_row.backend_type, config)
            except Exception as e:
                logger.exception(
                    f"无法初始化存储后端 (family_id={backend_row.family_id}, "
                    f"type={backend_row.backend_type}): {e}"
                )
                continue

            recovered = _requeue_stale_failures(db, backend_row.id)
            if recovered:
                db.commit()
                logger.info(
                    "文件同步自动恢复: %s 个失败文件重新入队 (family_id=%s)",
                    recovered,
                    backend_row.family_id,
                )

            pending = (
                db.query(FileRemoteLocation)
                .filter_by(backend_id=backend_row.id)
                .filter(FileRemoteLocation.sync_status.in_(["pending", "failed"]))
                .filter(FileRemoteLocation.retry_count < _MAX_SYNC_RETRIES)
                .limit(50)
                .all()
            )

            if not pending:
                continue

            # Pre-fetch all CachedFile rows in one query to avoid N+1
            file_ids = [loc.file_id for loc in pending]
            cached_files: dict = {
                cf.id: cf
                for cf in db.query(CachedFile).filter(CachedFile.id.in_(file_ids)).all()
            }

            any_synced = False
            path_mismatch_count = 0

            for loc in pending:
                cached_file = cached_files.get(loc.file_id)
                if cached_file is None or cached_file.deleted_at is not None:
                    loc.sync_status = "failed"
                    loc.last_error = "本地文件记录不存在或已删除"
                    db.commit()
                    continue

                # Guard against path traversal: local_path must resolve within UPLOAD_DIR
                resolved_path = Path(cached_file.local_path).resolve()
                if not resolved_path.is_relative_to(upload_dir):
                    path_mismatch_count += 1
                    loc.sync_status = "failed"
                    loc.last_error = f"路径越界，拒绝访问: {cached_file.local_path}"
                    db.commit()
                    logger.warning(
                        "文件同步路径越界: file_id=%s local_path=%s UPLOAD_DIR=%s "
                        "(backend 与 scheduler_worker 容器的卷挂载可能不一致)",
                        cached_file.id,
                        cached_file.local_path,
                        upload_dir,
                    )
                    continue

                try:
                    filename = Path(cached_file.local_path).name
                    content = await asyncio.to_thread(
                        _read_file, cached_file.local_path
                    )

                    remote_path = await asyncio.wait_for(
                        backend.save(content, filename, cached_file.date_dir),
                        timeout=30,
                    )
                    loc.sync_status = "synced"
                    loc.remote_path = remote_path
                    loc.remote_url = backend.get_url(remote_path)
                    loc.synced_at = datetime.now(UTC)
                    loc.last_error = None
                    loc.retry_count = 0
                    any_synced = True
                    db.commit()
                except StorageRateLimitError as e:
                    # A rate limit is not the file's fault — do NOT consume a retry.
                    # Stop this backend's batch and wait for the reset window.
                    loc.last_error = f"触发速率限制: {e}"
                    db.commit()
                    logger.warning(
                        "存储后端速率限制 (family_id=%s, reset_at=%s)，本轮停止同步该后端",
                        backend_row.family_id,
                        e.reset_at,
                    )
                    break
                except StorageFileSizeError as e:
                    # Permanent failure: retrying a too-large file will never succeed,
                    # so mark it failed immediately without burning the retry budget.
                    loc.sync_status = "failed"
                    loc.retry_count = _PERMANENT_FAILURE_RETRY
                    loc.last_error = str(e)
                    db.commit()
                    logger.error(
                        "文件超过后端大小限制，已标记失败: file_id=%s size=%s max=%s",
                        cached_file.id,
                        e.file_size,
                        e.max_size,
                    )
                except TimeoutError:
                    loc.retry_count += 1
                    loc.last_error = "上传超时 (30s)"
                    if loc.retry_count >= _MAX_SYNC_RETRIES:
                        loc.sync_status = "failed"
                    db.commit()
                    logger.warning("文件同步超时: %s", cached_file.id)
                except FileNotFoundError:
                    loc.retry_count += 1
                    loc.last_error = f"本地文件不存在: {cached_file.local_path}"
                    if loc.retry_count >= _MAX_SYNC_RETRIES:
                        loc.sync_status = "failed"
                    db.commit()
                    logger.warning("文件同步本地文件不存在: %s", cached_file.id)
                except StorageError as e:
                    loc.retry_count += 1
                    loc.last_error = str(e)
                    if loc.retry_count >= _MAX_SYNC_RETRIES:
                        loc.sync_status = "failed"
                    db.commit()
                    logger.warning("文件同步失败: %s", cached_file.id, exc_info=True)
                except Exception as e:
                    loc.retry_count += 1
                    loc.last_error = str(e)
                    if loc.retry_count >= _MAX_SYNC_RETRIES:
                        loc.sync_status = "failed"
                    db.commit()
                    logger.exception("文件同步异常: %s", cached_file.id)

            if path_mismatch_count:
                logger.error(
                    "文件同步路径越界 %s 个 (family_id=%s, UPLOAD_DIR=%s) — "
                    "检查 scheduler_worker 与 backend 容器的卷挂载是否一致",
                    path_mismatch_count,
                    backend_row.family_id,
                    upload_dir,
                )

            if any_synced:
                backend_row.last_synced_at = datetime.now(UTC)
                db.commit()

            lo, hi = backend.write_delay_range
            await asyncio.sleep(random.uniform(lo, hi))

    except Exception:
        logger.exception("文件同步任务异常")
    finally:
        db.close()


# ── Job 3: Audit log purge ────────────────────────────────────────────────────


def audit_log_purge_job() -> None:
    """Purge security audit log entries older than 90 days."""
    from packages.domain.audit.service import purge_old_audit_logs

    purge_old_audit_logs(retention_days=90)


def mcp_anomaly_scan_job() -> None:
    """Scan MCP access logs for anomalies and alert the owner."""
    from apps.backend.app.services.mcp_anomaly import (  # noqa: PLC0415
        scan_mcp_anomalies,
    )

    scan_mcp_anomalies()


# ── Job 3b: Consent lease expiry ─────────────────────────────────────────────


def consent_lease_expire_job() -> None:
    """Expire lapsed consent leases and shred their wrapped keys.

    Expiry is equivalent to revocation for the credential: the lease stops
    passing the gate and the wrapped OAuth token becomes undecryptable.
    """
    from datetime import UTC, datetime  # noqa: PLC0415

    from packages.db.models.consent_lease import ConsentLease  # noqa: PLC0415
    from packages.domain.consent.service import expire_lease  # noqa: PLC0415

    db = SessionLocal()
    expired = 0
    try:
        lapsed = (
            db.query(ConsentLease)
            .filter(
                ConsentLease.status == "active",
                ConsentLease.expires_at <= datetime.now(UTC),
            )
            .all()
        )
        for lease in lapsed:
            try:
                expire_lease(db, lease)
                from apps.backend.app.services.scheduled_task import (  # noqa: PLC0415
                    ensure_statement_import_task,
                )

                ensure_statement_import_task(
                    db, family_id=lease.family_id, enabled=False
                )
                db.commit()
                expired += 1
            except Exception:
                db.rollback()
                logger.exception("同意租约到期处理失败: lease_id=%s", lease.id)
        if expired:
            logger.info("同意租约到期处理: %s 份租约已失效并粉碎密钥", expired)
    except Exception:
        db.rollback()
        logger.exception("同意租约到期遍历失败")
    finally:
        db.close()


# ── Job 4: Revoked token cleanup ──────────────────────────────────────────────


def revoked_token_cleanup_job() -> None:
    """Purge expired revoked token records."""
    from packages.security.revoke_jti import (
        cleanup_expired_revoked_tokens,
    )

    db = SessionLocal()
    try:
        deleted = cleanup_expired_revoked_tokens(db)
        if deleted > 0:
            logger.info("清理过期撤销记录: %s 条", deleted)
    except Exception:
        logger.exception("撤销记录清理失败")
    finally:
        db.close()


# ── Job 5: Device session cleanup ────────────────────────────────────────────


def device_session_cleanup_job() -> None:
    """Expire stale DeviceSessions and purge old revoked ones."""
    from packages.domain.device.service import (
        cleanup_expired_device_sessions,
        delete_old_revoked_sessions,
    )

    db = SessionLocal()
    try:
        expired = cleanup_expired_device_sessions(db)
        purged = delete_old_revoked_sessions(db)
        if expired > 0 or purged > 0:
            logger.info("设备会话清理: 过期 %s 条，删除 %s 条", expired, purged)
    except Exception:
        logger.exception("设备会话清理失败")
    finally:
        db.close()


# ── Job 6: Reminder / notification checks ────────────────────────────────────


def reminder_job() -> None:
    """Run daily notification/reminder checks."""
    from packages.domain.notification.service import (
        run_scheduled_checks,
    )

    db = SessionLocal()
    try:
        run_scheduled_checks(db)
        logger.info("智能提醒定时检测完成")
    except Exception:
        logger.exception("智能提醒定时检测失败")
    finally:
        db.close()


# ── Job 7: Daily snapshot ─────────────────────────────────────────────────────


def snapshot_job() -> None:
    """Generate daily asset snapshots for all families."""
    from packages.domain.snapshot.service import (
        auto_generate_daily_snapshots,
    )

    db = SessionLocal()
    try:
        auto_generate_daily_snapshots(db)
        logger.info("每日快照生成完成")
    except Exception:
        logger.exception("每日快照生成失败")
    finally:
        db.close()


# ── Job 8: Auto report generation ─────────────────────────────────────────────


async def auto_report_job() -> None:
    """Trigger report generation for eligible families (daily 8:35)."""
    import httpx

    try:
        async with httpx.AsyncClient(timeout=60.0, trust_env=False) as client:
            from packages.security.service_auth.agent_jwt import create_system_token

            resp = await client.post(
                f"{settings.BACKEND_BASE_URL}/api/v1/internal/ai/auto-generate-reports",
                headers={
                    "Authorization": f"Bearer {create_system_token()}",
                },
            )
        if resp.status_code == 200:
            data = resp.json()
            logger.info(
                f"自动报告生成完成: 触发 {data.get('triggered', 0)} 个家庭, "
                f"跳过 {data.get('skipped', 0)} 个"
            )
        else:
            logger.warning("自动报告生成请求失败: status=%s", resp.status_code)
    except Exception:
        logger.exception("自动报告生成任务异常")


def _read_file(local_path: str) -> bytes:
    with open(local_path, "rb") as f:
        return f.read()


# ── Job 9: Weekly literacy report generation ──────────────────────────────


def literacy_report_weekly_job() -> None:
    """Generate weekly literacy reports for all children in all families."""
    from datetime import date, timedelta

    from packages.db.models.user import User

    db = SessionLocal()
    try:
        # Compute last Sunday (start of current week)
        today = date.today()
        days_since_sunday = (today.weekday() + 1) % 7
        week_start = today - timedelta(days=days_since_sunday)

        children = (
            db.query(User).filter(User.role == "child", User.is_active.is_(True)).all()
        )

        if not children:
            logger.info("识字周报: 无活跃儿童用户")
            return

        # Lazy import the async service — run via asyncio
        import asyncio

        from packages.domain.literacy.service import (
            generate_weekly_report,
        )

        async def _generate_all():
            count = 0
            for child in children:
                try:
                    await generate_weekly_report(db, child, week_start)
                    count += 1
                except Exception as e:
                    logger.warning(f"识字周报生成失败 (child_id={child.id}): {e}")
            return count

        count = asyncio.run(_generate_all())
        logger.info("识字周报生成完成: %s/%s 位儿童", count, len(children))
    except Exception:
        logger.exception("识字周报定时任务异常")
    finally:
        db.close()


# ── Job 10: Daily notification digest ─────────────────────────────────────────


def _parse_digest_time(value: str) -> tuple[int, int] | None:
    """Parse an ``HH:MM`` digest_time string. Returns None when malformed."""
    parts = value.strip().split(":")
    if len(parts) != 2:
        return None
    try:
        hour, minute = int(parts[0]), int(parts[1])
    except ValueError:
        return None
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    return hour, minute


def _in_digest_window(digest_time: str, now: datetime, window_minutes: int = 2) -> bool:
    """True when *now* falls within ±window_minutes of *digest_time*.

    The job runs every 5 minutes, so a ±2-minute window covers the full
    interval without letting one channel match twice. The comparison is
    circular over the day so 00:01 is correctly matched at 23:59.
    """
    parsed = _parse_digest_time(digest_time)
    if parsed is None:
        return False
    target_seconds = parsed[0] * 3600 + parsed[1] * 60
    now_seconds = now.hour * 3600 + now.minute * 60
    diff = abs(now_seconds - target_seconds)
    diff = min(diff, 86400 - diff)
    return diff <= window_minutes * 60


async def notification_digest_job() -> None:
    """Send daily digest notifications for channels whose digest_time is now.

    Runs every 5 minutes and only processes channels whose configured
    ``digest_time`` falls inside the current window, so per-channel delivery
    times set by the user actually take effect.
    """
    from packages.db.session import SessionLocal  # noqa: PLC0415

    db = SessionLocal()
    try:
        from apps.backend.app.services.notification.dispatcher import (
            _dispatch_digest,  # noqa: PLC0415
        )
        from packages.db.models.notification_channel import (
            NotificationChannel,  # noqa: PLC0415
        )

        # Digest times are server-local (not UTC). Ensure the server timezone
        # matches user expectations, or convert digest_time to UTC before comparison.
        # The _in_digest_window function uses the same convention.
        now = datetime.now()
        # Only telegram / feishu can deliver digests today. The UI and create/
        # update endpoints pin email and webpush channels to `immediate`, but
        # a pre-existing stale row would otherwise cause every pending reminder
        # to get a failed ReminderNotification row (the cascade the reliability
        # reviewer flagged).
        candidates = (
            db.query(NotificationChannel)
            .filter(
                NotificationChannel.digest_mode == "daily",
                NotificationChannel.is_enabled == True,  # noqa: E712
                NotificationChannel.channel_type.in_(("telegram", "feishu")),
            )
            .all()
        )
        due = [c for c in candidates if _in_digest_window(c.digest_time, now)]
        if not due:
            return
        for channel in due:
            try:
                await _dispatch_digest(db, channel)
            except Exception:
                logger.exception("Digest send failed for channel %s", channel.id)
        logger.info(
            "Notification digest job completed: %d/%d channels due",
            len(due),
            len(candidates),
        )
    except Exception:
        logger.exception("Notification digest job failed")
    finally:
        db.close()


# ── Job 11: Travel trip auto-transitions (R5) ────────────────────────────────


def travel_transition_job() -> None:
    """Auto-transition trip statuses based on dates and send notifications.

    R5: planning → active uses a hybrid model:
    - On departure_date, suggest activation via notification
    - If not activated within 24 hours, auto-transition to active
    - Past return_date with unsettled expenses: show "待结算" notification
    """
    from datetime import date, timedelta  # noqa: PLC0415

    from packages.db.models.trip import Trip  # noqa: PLC0415

    db = SessionLocal()
    try:
        today = date.today()

        # 1. Auto-activate: departure_date was 24+ hours ago and still planning
        auto_activate_cutoff = today - timedelta(days=1)
        stale_planning = (
            db.query(Trip)
            .filter(
                Trip.status == "planning",
                Trip.is_active == True,  # noqa: E712
                Trip.departure_date <= auto_activate_cutoff,
            )
            .all()
        )
        for trip in stale_planning:
            trip.status = "active"
            logger.info(
                "Trip %s (%s) auto-activated (departure_date=%s, >24h overdue)",
                trip.id,
                trip.name,
                trip.departure_date,
            )

        # 2. Notify about trips departing today (activation suggestion)
        today_departures = (
            db.query(Trip)
            .filter(
                Trip.status == "planning",
                Trip.is_active == True,  # noqa: E712
                Trip.departure_date == today,
            )
            .all()
        )
        for trip in today_departures:
            logger.info(
                "Trip %s (%s) departure today — notification suggested for activation",
                trip.id,
                trip.name,
            )
            # TODO: integrate with notification service when travel notifications are registered

        # 3. Notify about unsettled trips past return_date
        unsettled_trips = (
            db.query(Trip)
            .filter(
                Trip.status == "active",
                Trip.is_active == True,  # noqa: E712
                Trip.return_date != None,  # noqa: E711
                Trip.return_date < today,
            )
            .all()
        )
        for trip in unsettled_trips:
            logger.info(
                "Trip %s (%s) past return_date — '待结算' notification suggested",
                trip.id,
                trip.name,
            )
            # TODO: integrate with notification service when travel notifications are registered

        db.commit()
        logger.info(
            "Travel transition job completed: %d auto-activated, %d departing today, %d unsettled",
            len(stale_planning),
            len(today_departures),
            len(unsettled_trips),
        )
    except Exception:
        logger.exception("Travel transition job failed")
    finally:
        db.close()


# ── Job 12: Family data backup ────────────────────────────────────────────────


async def family_backup_job() -> None:
    """Back up every family that has an active storage backend.

    One family's failure never stops the others: a revoked token for family A
    must not cost family B its backup. Failures are recorded per family so a
    streak is visible to the operator rather than buried in logs.
    """
    from packages.db.models.storage_backend import (
        StorageBackend as StorageBackendModel,
    )
    from packages.domain.backup.orchestrator import create_backup

    db = SessionLocal()
    try:
        families = [
            row.family_id
            for row in db.query(StorageBackendModel)
            .filter(StorageBackendModel.is_active.is_(True))
            .all()
        ]
        if not families:
            logger.debug("家庭备份: 没有启用的存储后端，跳过")
            return

        for family_id in families:
            try:
                if _already_backed_up_today(db, family_id):
                    logger.info("家庭备份跳过（今日已完成）: family_id=%s", family_id)
                    continue
                run, payload = await create_backup(
                    db, family_id, trigger_type="scheduled"
                )
                db.commit()
                logger.info(
                    "家庭备份完成: family_id=%s path=%s size=%s",
                    family_id,
                    run.file_path,
                    run.file_size,
                )
                await _prune_old_backups(db, family_id)
            except Exception as exc:
                db.rollback()
                logger.error(
                    "家庭备份失败: family_id=%s error=%s", family_id, exc, exc_info=True
                )
                _report_failure_streak(db, family_id)
    except Exception:
        logger.exception("家庭备份任务异常")
    finally:
        db.close()


async def _prune_old_backups(db, family_id: int) -> None:
    """Delete dated backup directories beyond the retention count."""
    from packages.core.settings import settings
    from packages.domain.backup.orchestrator import BACKUP_ROOT, resolve_backend

    try:
        backend = resolve_backend(db, family_id)
        if backend is None:
            return
        entries = await backend.list(BACKUP_ROOT)
        days = sorted(
            {e["path"].rstrip("/").rsplit("/", 1)[-1] for e in entries if e.get("path")}
        )
        excess = days[: max(0, len(days) - settings.BACKUP_RETENTION_COUNT)]
        for day in excess:
            await backend.delete(f"{BACKUP_ROOT}/{day}")
            logger.info("清理旧备份: family_id=%s day=%s", family_id, day)
    except Exception:
        # Pruning is housekeeping; never let it fail a backup that succeeded.
        logger.warning("清理旧备份失败: family_id=%s", family_id, exc_info=True)


def _report_failure_streak(db, family_id: int) -> None:
    """Escalate a family that has failed repeatedly to CRITICAL."""
    from packages.db.models.backup_run import BackupRun

    latest = (
        db.query(BackupRun)
        .filter(BackupRun.family_id == family_id)
        .order_by(BackupRun.created_at.desc())
        .first()
    )
    if latest is None or latest.status != "failed":
        return
    if latest.consecutive_failures >= 3:
        logger.critical(
            "家庭备份连续失败 %s 次: family_id=%s last_error=%s — "
            "请检查存储后端令牌是否有效、仓库是否可写",
            latest.consecutive_failures,
            family_id,
            latest.error_message,
        )


def _already_backed_up_today(db, family_id: int) -> bool:
    """True when a scheduled backup already succeeded for today.

    A cron job with coalesce still re-fires after a restart on the same day, so
    the run itself decides whether today is already covered. Manual backups do
    not count: they are an extra snapshot, not a substitute for the daily one.
    """
    from datetime import UTC, datetime

    from packages.db.models.backup_run import BackupRun

    today = datetime.now(UTC).strftime("%Y%m%d")
    existing = (
        db.query(BackupRun)
        .filter(
            BackupRun.family_id == family_id,
            BackupRun.backup_date == today,
            BackupRun.trigger_type == "scheduled",
            BackupRun.status == "success",
        )
        .first()
    )
    return existing is not None


# ── Job 13: Scheduled task polling ─────────────────────────────────────────────


async def scheduled_task_poll_job() -> None:
    """Poll for due scheduled tasks and dispatch each to the backend."""
    from datetime import UTC, datetime, timedelta

    import httpx

    from packages.db.models.family import Family
    from packages.db.models.scheduled_task import ScheduledTask, ScheduledTaskStatus
    from packages.security.service_auth.agent_jwt import create_system_token

    db = SessionLocal()
    try:
        stale_cutoff = datetime.now(UTC) - timedelta(minutes=10)
        stale_count = (
            db.query(ScheduledTask)
            .filter(
                ScheduledTask.status == ScheduledTaskStatus.RUNNING,
                ScheduledTask.updated_at < stale_cutoff,
            )
            .update(
                {ScheduledTask.status: ScheduledTaskStatus.IDLE},
                synchronize_session=False,
            )
        )
        if stale_count > 0:
            db.commit()
            logger.info("重置 %d 个卡死的运行中任务", stale_count)

        now = datetime.now(UTC)
        # Only families with AI enabled can run these tasks: the backend rejects
        # every dispatch for a family whose master switch is off with
        # AI_NOT_ENABLED (403). Dispatching anyway marks the task failed and
        # reschedules it for the next slot, so the same row is rejected again
        # every day/week forever. Filtering here skips the doomed call entirely.
        due_tasks = (
            db.query(ScheduledTask)
            .join(Family, Family.id == ScheduledTask.family_id)
            .filter(
                ScheduledTask.is_enabled.is_(True),
                ScheduledTask.next_run_at <= now,
                ScheduledTask.status != ScheduledTaskStatus.RUNNING,
                Family.ai_enabled.is_(True),
            )
            .all()
        )

        if not due_tasks:
            return

        logger.info("发现 %d 个到期任务", len(due_tasks))

        # One client for the whole batch: each task would otherwise pay a fresh
        # TCP+TLS handshake to the backend, once per task per minute.
        async with httpx.AsyncClient(timeout=300.0, trust_env=False) as client:
            for task in due_tasks:
                task_id = task.id

                updated = (
                    db.query(ScheduledTask)
                    .filter(
                        ScheduledTask.id == task_id,
                        ScheduledTask.status != ScheduledTaskStatus.RUNNING,
                    )
                    .update(
                        {ScheduledTask.status: ScheduledTaskStatus.RUNNING},
                        synchronize_session=False,
                    )
                )
                db.commit()

                if updated != 1:
                    logger.warning("任务 %d 已被其他进程锁定，跳过", task_id)
                    continue

                # Read the schedule only after taking the lock: an owner may have
                # edited cron_expression between the batch SELECT and this commit,
                # and computing next_run_at from the pre-edit value would silently
                # overwrite their change with one derived from the old expression.
                cron_expression = task.cron_expression

                try:
                    resp = await client.post(
                        f"{settings.BACKEND_BASE_URL}/api/v1/internal/ai/scheduled-tasks/execute",
                        headers={
                            "Authorization": f"Bearer {create_system_token()}",
                        },
                        json={"task_id": task_id},
                    )

                    if resp.status_code == 200:
                        next_run = _next_run_after(cron_expression)
                        db.query(ScheduledTask).filter(
                            ScheduledTask.id == task_id
                        ).update(
                            {
                                ScheduledTask.last_run_at: datetime.now(UTC),
                                ScheduledTask.status: ScheduledTaskStatus.SUCCESS,
                                ScheduledTask.next_run_at: next_run,
                                ScheduledTask.last_error: None,
                            },
                            synchronize_session=False,
                        )
                        db.commit()
                        logger.info("任务 %d 执行成功，下次执行 %s", task_id, next_run)
                    else:
                        error_msg = f"HTTP {resp.status_code}: {resp.text[:500]}"
                        _record_failure(db, task_id, cron_expression, error_msg)
                        logger.warning("任务 %d 执行失败: %s", task_id, error_msg)

                except Exception as e:
                    error_msg = str(e)[:1000]
                    _record_failure(db, task_id, cron_expression, error_msg)
                    logger.exception("任务 %d 执行异常: %s", task_id, e)

    except Exception:
        logger.exception("定时任务轮询异常")
    finally:
        db.close()


def _next_run_after(cron_expression: str) -> datetime:
    """Next fire time for ``cron_expression``, falling back to a retry window.

    A stored expression that no longer parses must not strand the row: returning
    a future timestamp lets the task retry on the next schedule instead of being
    re-dispatched on every poll.
    """
    from datetime import timedelta

    from packages.core.cron import compute_next_run_at

    try:
        return compute_next_run_at(cron_expression)
    except Exception:
        logger.warning("cron 表达式无法解析: %s，改为 1 小时后重试", cron_expression)
        return datetime.now(UTC) + timedelta(hours=1)


def _record_failure(db, task_id: int, cron_expression: str, error_msg: str) -> None:
    """Mark a task failed without letting it block the next scheduled slot.

    ``next_run_at`` advances on failure too — a due row that stays due would be
    re-dispatched on every poll, turning one backend error into an unbounded
    1-minute retry loop.
    """
    from packages.db.models.scheduled_task import ScheduledTask, ScheduledTaskStatus

    db.query(ScheduledTask).filter(ScheduledTask.id == task_id).update(
        {
            ScheduledTask.status: ScheduledTaskStatus.FAILED,
            ScheduledTask.last_error: error_msg[:1000],
            ScheduledTask.next_run_at: _next_run_after(cron_expression),
        },
        synchronize_session=False,
    )
    db.commit()


# ── Job 14: Empirical difficulty calculation ──────────────────────────────────


def empirical_difficulty_job() -> None:
    """Calculate empirical difficulty from PracticeAttempt data and update Questions.

    Runs daily. For each question with ≥10 attempts, computes a weighted
    difficulty score from accuracy, response time, and retry rate, then
    stores it in Question.empirical_difficulty.
    """
    from apps.backend.app.services.learning.difficulty_calculator import (  # noqa: PLC0415
        batch_update_empirical_difficulty,
        get_difficulty_stats,
    )

    db = SessionLocal()
    try:
        stats_before = get_difficulty_stats(db)
        logger.info(
            "经验难度计算开始: 总题目=%s, 已有经验难度=%s (%s%%)",
            stats_before["total_questions"],
            stats_before["with_empirical"],
            stats_before["coverage_pct"],
        )

        result = batch_update_empirical_difficulty(db)

        stats_after = get_difficulty_stats(db)
        logger.info(
            "经验难度计算完成: 更新=%s, 跳过=%s, 覆盖率=%s%% (前=%s%%)",
            result["updated"],
            result["skipped"],
            stats_after["coverage_pct"],
            stats_before["coverage_pct"],
        )
    except Exception:
        logger.exception("经验难度计算任务失败")
    finally:
        db.close()


# ── Job 15: Per-Skill BKT parameter calibration ──────────────────────────────


def bkt_calibration_job() -> None:
    """Fit per-skill BKT parameters from PracticeAttempt data.

    Runs weekly. For each topic with ≥20 attempts, fits individual BKT
    parameters (P(L0), P(T), P(G), P(S)) and caches them for use by
    BayesianKnowledgeTracingEstimator.
    """
    from apps.backend.app.services.learning.bkt_calibration import (  # noqa: PLC0415
        batch_fit_parameters,
        clear_cache,
        get_fit_stats,
    )

    db = SessionLocal()
    try:
        stats_before = get_fit_stats(db)
        logger.info(
            "BKT参数校准开始: 有数据主题=%s, 已拟合=%s (%s%%)",
            stats_before["total_topics_with_data"],
            stats_before["fitted_topics"],
            stats_before["coverage_pct"],
        )

        # Clear old cache and refit
        clear_cache()
        results = batch_fit_parameters(db)

        stats_after = get_fit_stats(db)
        fitted_count = sum(1 for p in results.values() if p.is_fitted)

        logger.info(
            "BKT参数校准完成: 拟合=%s, 覆盖率=%s%% (前=%s%%)",
            fitted_count,
            stats_after["coverage_pct"],
            stats_before["coverage_pct"],
        )
    except Exception:
        logger.exception("BKT参数校准任务失败")
    finally:
        db.close()
