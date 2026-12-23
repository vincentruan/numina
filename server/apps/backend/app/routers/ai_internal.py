"""Backend 内部端点 — 仅供 agent 微服务调用。

所有端点使用 verify_agent_token dependency 验证 service-to-service token，
并以 X-Family-Id header 中的 family_id 为边界过滤数据。
"""

import json
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Literal

from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from apps.backend.app.auth.ai_deps import verify_agent_token
from apps.backend.app.database import get_db
from apps.backend.app.errors import AppError, ErrorCode
from apps.backend.app.models.ai_provider_config import (
    AIProviderConfig,
)
from apps.backend.app.models.family_mcp_server import FamilyMCPServer
from apps.backend.app.models.family_web_search_provider import FamilyWebSearchProvider
from apps.backend.app.models.skill_registry import SkillRegistry
from apps.backend.app.schemas.ai_task import (
    TaskCheckpointRequest,
    TaskCompleteRequest,
    TaskFailRequest,
    TaskHeartbeatRequest,
    TaskProgressRequest,
)
from packages.core.logging import get_logger

if TYPE_CHECKING:
    from apps.backend.app.models.ai_chat_session import AIChatSession
from apps.backend.app.models.user import User
from apps.backend.app.routers.ai_config import get_active_configs_with_recovery
from apps.backend.app.services import dashboard as dashboard_service
from apps.backend.app.services.ai_crypto import decrypt_api_key
from apps.backend.app.services.circuit_breaker.adapters.ai_provider import (
    AIProviderAdapter,
)
from apps.backend.app.services.web_search_provider_registry import get_provider_template
from packages.core.roles import UserRole

router = APIRouter(prefix="/internal", tags=["internal-agent"])


def _get_mock_user(family_id: str, db: Session) -> User:
    """为 agent 调用构造一个代理 User 对象（使用家庭 owner）。"""
    user = (
        db.query(User)
        .filter(
            User.family_id == family_id, User.role == UserRole.OWNER, User.is_active
        )
        .first()
    )
    if not user:
        # fallback: 取任意活跃成员
        user = (
            db.query(User).filter(User.family_id == family_id, User.is_active).first()
        )
    if not user:
        raise AppError(ErrorCode.FAMILY_NO_ACTIVE_MEMBERS)
    return user


@router.get("/dashboard/overview")
def internal_get_overview(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    user = _get_mock_user(family_id, db)
    return dashboard_service.get_overview(db, user)


@router.get("/dashboard/allocation")
def internal_get_allocation(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    user = _get_mock_user(family_id, db)
    return dashboard_service.get_allocation(db, user)


@router.get("/dashboard/trend")
def internal_get_trend(
    period: str = Query("year"),
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    user = _get_mock_user(family_id, db)
    return dashboard_service.get_trend(db, user, period)


@router.get("/dashboard/low-usage")
def internal_get_low_usage(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    user = _get_mock_user(family_id, db)
    return dashboard_service.get_low_usage_assets(db, user)


@router.get("/dashboard/daily-cost-ranking")
def internal_get_daily_cost(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    user = _get_mock_user(family_id, db)
    return dashboard_service.get_daily_cost_ranking(db, user)


@router.get("/dashboard/expiring-soon")
def internal_get_expiring_soon(
    days_threshold: int | None = Query(None),
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    user = _get_mock_user(family_id, db)
    if days_threshold is None:
        from apps.backend.app.services.config_service import get_family_setting

        days_threshold = get_family_setting(
            db, int(family_id), "dashboard_expiring_days_threshold"
        )
    return dashboard_service.get_expiring_soon_assets(db, user, days_threshold)


@router.get("/liabilities")
def internal_get_liabilities(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    from apps.backend.app.models.liability import Liability

    liabilities = (
        db.query(Liability)
        .filter(Liability.family_id == family_id, Liability.is_active)
        .all()
    )
    return [
        {
            "id": li.id,
            "category": li.category,
            "remaining_amount": float(li.remaining_amount)
            if li.remaining_amount is not None
            else None,
            "original_amount": float(li.original_amount)
            if li.original_amount is not None
            else None,
            "monthly_payment": float(li.monthly_payment)
            if li.monthly_payment is not None
            else None,
            "interest_rate": li.interest_rate,
            "start_date": li.start_date.isoformat() if li.start_date else None,
            "end_date": li.end_date.isoformat() if li.end_date else None,
            "currency": li.currency,
        }
        for li in liabilities
    ]


@router.get("/ai/config")
def internal_get_ai_config(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """返回家庭已启用的 AI 供应商列表（按 display_order 排序）。

    三态熔断逻辑：
    - closed: 正常供应商，包含在列表中
    - half_open: 探测恢复，包含在列表中（agent 决定路由概率）
    - open: 熔断中，排除列表（除非恢复时间匹配触发 half_open）

    返回 circuit_state 和 circuit_reason 供 agent 路由决策。
    """
    all_cfgs = get_active_configs_with_recovery(db, int(family_id))

    if not all_cfgs:
        # No AI providers configured, but web search providers might exist
        family_id_int = int(family_id)
        web_search_providers_query = (
            db.query(FamilyWebSearchProvider)
            .filter(
                FamilyWebSearchProvider.family_id == family_id_int,
                FamilyWebSearchProvider.is_enabled,
                FamilyWebSearchProvider.circuit_state != "open",
            )
            .order_by(FamilyWebSearchProvider.display_order.asc())
            .all()
        )

        web_search_providers = []
        for provider in web_search_providers_query:
            template = get_provider_template(provider.provider_name)
            api_key = None
            if provider.api_key_encrypted:
                api_key = decrypt_api_key(provider.api_key_encrypted)

            web_search_providers.append(
                {
                    "provider_id": provider.id,
                    "provider_name": provider.provider_name,
                    "provider_class": template.get("provider_class")
                    if template
                    else None,
                    "api_key": api_key,
                    "max_results": provider.max_results,
                }
            )

        websearch_mcp_servers = (
            db.query(FamilyMCPServer)
            .filter(
                FamilyMCPServer.family_id == family_id_int,
                FamilyMCPServer.is_enabled,
                FamilyMCPServer.mcp_type == "websearch",
            )
            .all()
        )

        web_search_mcp_servers = [
            {
                "name": mcp.name,
                "url": mcp.url,
                "transport": mcp.transport,
            }
            for mcp in websearch_mcp_servers
        ]

        return {
            "ai_enabled": False,
            "providers": [],
            "web_search_providers": web_search_providers,
            "web_search_mcp_servers": web_search_mcp_servers,
        }

    providers = []
    for cfg in all_cfgs:
        api_key = decrypt_api_key(cfg.api_key_encrypted or "")
        if not api_key:
            continue

        providers.append(
            {
                "config_id": str(cfg.id),
                "ai_provider": cfg.provider,
                "api_key": api_key,
                "ai_base_url": cfg.base_url,
                "ai_model_id": cfg.model_id,
                "ai_vision_model_id": cfg.vision_model_id,
                "model_2_id": cfg.model_2_id,
                "model_3_id": cfg.model_3_id,
                "model_1_capabilities": _parse_capabilities(cfg.model_1_capabilities),
                "model_2_capabilities": _parse_capabilities(cfg.model_2_capabilities),
                "model_3_capabilities": _parse_capabilities(cfg.model_3_capabilities),
                "timeout_seconds": cfg.timeout_seconds
                if cfg.timeout_seconds is not None
                else 60,
                # Circuit breaker metadata for agent routing decisions
                "circuit_state": cfg.circuit_state,
                "circuit_reason": cfg.circuit_reason,
                "recovery_schedule": cfg.recovery_schedule,
                "failure_count": cfg.failure_count or 0,
                "display_order": cfg.display_order or 0,
            }
        )

    # Adapter methods commit internally on each state transition

    # Query enabled web search providers (exclude open circuit state)
    family_id_int = int(family_id)
    web_search_providers_query = (
        db.query(FamilyWebSearchProvider)
        .filter(
            FamilyWebSearchProvider.family_id == family_id_int,
            FamilyWebSearchProvider.is_enabled,
            FamilyWebSearchProvider.circuit_state != "open",
        )
        .order_by(FamilyWebSearchProvider.display_order.asc())
        .all()
    )

    web_search_providers = []
    for provider in web_search_providers_query:
        template = get_provider_template(provider.provider_name)
        api_key = None
        if provider.api_key_encrypted:
            api_key = decrypt_api_key(provider.api_key_encrypted)

        web_search_providers.append(
            {
                "provider_id": provider.id,
                "provider_name": provider.provider_name,
                "provider_class": template.get("provider_class") if template else None,
                "api_key": api_key,
                "max_results": provider.max_results,
            }
        )

    # Query enabled websearch-type MCP servers
    websearch_mcp_servers = (
        db.query(FamilyMCPServer)
        .filter(
            FamilyMCPServer.family_id == family_id_int,
            FamilyMCPServer.is_enabled,
            FamilyMCPServer.mcp_type == "websearch",
        )
        .all()
    )

    web_search_mcp_servers = [
        {
            "name": mcp.name,
            "url": mcp.url,
            "transport": mcp.transport,
        }
        for mcp in websearch_mcp_servers
    ]

    return {
        "ai_enabled": bool(providers),
        "providers": providers,
        "web_search_providers": web_search_providers,
        "web_search_mcp_servers": web_search_mcp_servers,
    }


def _parse_capabilities(cap_str: str | None) -> list[str]:
    if not cap_str:
        return []
    try:
        return [str(x) for x in json.loads(cap_str)]
    except Exception:
        return []


class CircuitEventRequest(BaseModel):
    error_code: int
    error_type: Literal[
        "transient_rate_limit",
        "transient_server",
        "transient_timeout",
        "transient_network",
        "permanent_auth",
        "permanent_account",
    ]
    error_message: str | None = None


@router.post("/ai/config/{config_id}/circuit-event")
def internal_circuit_event(
    config_id: int,
    body: CircuitEventRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """记录供应商调用失败，根据错误类型触发熔断逻辑。

    错误类型分类：
    - permanent_auth (401/403): 立即熔断，无自动恢复时间
    - permanent_account (410/账号删除): 立即熔断，无自动恢复时间
    - transient_*: 累计失败次数，达到阈值后熔断，设置恢复时间
    """
    cfg = (
        db.query(AIProviderConfig)
        .filter(
            AIProviderConfig.id == config_id,
            AIProviderConfig.family_id == family_id,
        )
        .first()
    )
    if not cfg:
        raise AppError(ErrorCode.FAMILY_NOT_FOUND)

    adapter = AIProviderAdapter(config_id, int(family_id))
    adapter.bind(cfg)
    result = adapter.record_failure(body.error_type, db)
    return result


@router.post("/ai/config/{config_id}/circuit-reset")
def internal_circuit_reset(
    config_id: int,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """成功调用后重置熔断计数，或手动重置熔断状态。"""
    cfg = (
        db.query(AIProviderConfig)
        .filter(
            AIProviderConfig.id == config_id,
            AIProviderConfig.family_id == family_id,
        )
        .first()
    )
    if not cfg:
        raise AppError(ErrorCode.FAMILY_NOT_FOUND)

    adapter = AIProviderAdapter(config_id, int(family_id))
    adapter.bind(cfg)
    adapter.reset(db)
    return {"ok": True, "circuit_state": "closed"}


class HalfOpenResultRequest(BaseModel):
    success: bool


class WebSearchCircuitReportRequest(BaseModel):
    failure_type: Literal[
        "transient_rate_limit",
        "transient_server",
        "transient_timeout",
        "transient_network",
        "permanent_auth",
        "permanent_account",
    ]
    error_message: str | None = None


@router.post("/ai/web-search/{provider_id}/circuit")
def internal_web_search_circuit_report(
    provider_id: int,
    body: WebSearchCircuitReportRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """记录 web search 供应商调用失败，触发熔断逻辑。

    错误类型分类：
    - permanent_auth/permanent_account: 立即熔断，无自动恢复
    - transient_*: 累计失败次数，达到阈值后熔断
    """
    from apps.backend.app.services.web_search_circuit_service import (
        WebSearchCircuitService,
    )

    provider = (
        db.query(FamilyWebSearchProvider)
        .filter(
            FamilyWebSearchProvider.id == provider_id,
            FamilyWebSearchProvider.family_id == int(family_id),
        )
        .first()
    )
    if not provider:
        raise AppError(ErrorCode.NOT_FOUND)

    WebSearchCircuitService.report_failure(provider_id, body.failure_type, db)
    db.refresh(provider)

    return {
        "ok": True,
        "circuit_state": provider.circuit_state,
        "circuit_reason": provider.circuit_reason,
    }


@router.post("/ai/config/{config_id}/half-open-result")
def internal_half_open_result(
    config_id: int,
    body: HalfOpenResultRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """记录 half-open 状态下的调用结果（成功或失败）。

    Agent 在 half_open 状态调用供应商后，通过此端点报告结果。
    Backend 累计计数，下次 /ai/config 请求时计算成功率决定是否关闭熔断。
    """
    cfg = (
        db.query(AIProviderConfig)
        .filter(
            AIProviderConfig.id == config_id,
            AIProviderConfig.family_id == family_id,
        )
        .first()
    )
    if not cfg:
        raise AppError(ErrorCode.FAMILY_NOT_FOUND)

    # Only accept results when in half_open state — return 409 Conflict otherwise
    if cfg.circuit_state != "half_open":
        raise AppError(
            ErrorCode.AI_TASK_IN_PROGRESS,
            f"Provider not in half_open state (current: {cfg.circuit_state})",
        )

    adapter = AIProviderAdapter(config_id, int(family_id))
    adapter.bind(cfg)
    return adapter.record_half_open_result(body.success, db)


@router.get("/skill-registry/{family_id}")
def get_skill_registry(
    family_id: str,
    auth_family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
) -> list[dict]:
    """Internal endpoint for agent to fetch family skill registry.

    Uses verify_agent_token dependency like other internal routes.
    The family_id in path must match the authenticated family_id from token.
    """
    # Verify path family_id matches authenticated family_id
    if family_id != auth_family_id:
        raise AppError(ErrorCode.FORBIDDEN, "family_id mismatch")

    # Convert str to int for database query (Snowflake IDs are passed as strings)
    family_id_int = int(family_id)
    records = (
        db.query(SkillRegistry).filter(SkillRegistry.family_id == family_id_int).all()
    )
    return [
        {
            "skill_id": r.skill_id,
            "skill_type": r.skill_type,
            "name": r.name,
            "description": r.description,
            "icon": r.icon,
            "color": r.color,
            "input_mode": r.input_mode,
            "is_enabled": r.is_enabled,
            "display_order": r.display_order,
        }
        for r in records
    ]


@router.get("/ai/mcp-servers")
def internal_get_mcp_servers(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """返回家庭已启用的 MCP server 列表（含解密 env_vars），供 agent 注入 DeerFlow。"""
    servers = (
        db.query(FamilyMCPServer)
        .filter(
            FamilyMCPServer.family_id == family_id,
            FamilyMCPServer.is_enabled.is_(True),
        )
        .all()
    )

    result = []
    for s in servers:
        env_vars: dict = {}
        if s.env_vars_encrypted:
            raw = decrypt_api_key(s.env_vars_encrypted)
            if raw:
                try:
                    env_vars = json.loads(raw)
                except Exception:
                    env_vars = {}
        result.append(
            {
                "id": s.id,
                "name": s.name,
                "url": s.url,
                "transport": s.transport,
                "env_vars": env_vars,
            }
        )
    return result


# ---------------------------------------------------------------------------
# AI Session CRUD — agent writes session metadata here instead of local SQLite
# ---------------------------------------------------------------------------


class SessionUpsertRequest(BaseModel):
    session_id: str
    user_id: str | None = None
    agent_id: str | None = None
    last_model: str | None = None
    source: str | None = None
    parent_thread_id: str | None = None


class SessionSummaryRequest(BaseModel):
    summary: str | None = None
    model: str | None = None
    status: str = "completed"
    title: str | None = None
    is_pinned: bool | None = None


class ReportResultRequest(BaseModel):
    """U4 step 7: agent worker → backend report persistence."""

    report_json: dict
    markdown_file_path: str | None = None


def _session_to_dict(s: "object") -> dict:
    return {
        "session_id": str(s.id),  # type: ignore[attr-defined]
        "thread_id": s.thread_id,  # type: ignore[attr-defined]
        "family_id": str(s.family_id),  # type: ignore[attr-defined]
        "user_id": str(s.user_id) if s.user_id else None,  # type: ignore[attr-defined]
        "agent_id": str(s.agent_id) if s.agent_id else None,  # type: ignore[attr-defined]
        "title": s.title,  # type: ignore[attr-defined]
        "original_title": s.original_title,  # type: ignore[attr-defined]
        "status": s.status,  # type: ignore[attr-defined]
        "last_message_summary": s.last_message_summary,  # type: ignore[attr-defined]
        "last_model": s.last_model,  # type: ignore[attr-defined]
        "is_pinned": s.is_pinned,  # type: ignore[attr-defined]
        "source": s.source,  # type: ignore[attr-defined]
        "parent_thread_id": s.parent_thread_id,  # type: ignore[attr-defined]
        "created_at": s.created_at.isoformat() if s.created_at else None,  # type: ignore[attr-defined]
        "updated_at": s.updated_at.isoformat() if s.updated_at else None,  # type: ignore[attr-defined]
    }


def _find_session_row(
    db: Session,
    session_id: str,
) -> "AIChatSession | None":
    """Look up an ai_chat_sessions row by PK (snowflake) or thread_id (UUID).

    The ``session_id`` parameter comes from the agent and is either a numeric
    snowflake string (Path A: backend chat_stream) or a LangGraph UUID string
    (Path B: frontend createThread).  Numeric IDs match the ``id`` PK; UUIDs
    match the ``thread_id`` column.
    """
    from apps.backend.app.models.ai_chat_session import AIChatSession

    try:
        int_id = int(session_id)
        return db.query(AIChatSession).filter(AIChatSession.id == int_id).first()
    except (ValueError, TypeError):
        # UUID format — look up by the thread_id column
        return (
            db.query(AIChatSession)
            .filter(AIChatSession.thread_id == session_id)
            .first()
        )


@router.post("/ai/sessions/upsert")
def internal_upsert_session(
    body: SessionUpsertRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    from apps.backend.app.models.ai_chat_session import AIChatSession
    from apps.backend.app.utils.snowflake import next_id

    # Determine whether the caller passed a snowflake PK or a UUID thread_id.
    is_uuid = False
    try:
        int(body.session_id)
    except (ValueError, TypeError):
        is_uuid = True

    row = _find_session_row(db, body.session_id)
    if row is None:
        if is_uuid:
            # Path B: agent generated a UUID thread_id.  Generate a snowflake
            # PK and store the UUID in the thread_id column so subsequent
            # lookups by UUID can find this row.
            row = AIChatSession(
                id=next_id(),
                thread_id=body.session_id,
                family_id=int(family_id),
                user_id=int(body.user_id) if body.user_id else None,
                agent_id=int(body.agent_id) if body.agent_id else None,
                last_model=body.last_model,
                source=body.source,
                parent_thread_id=body.parent_thread_id,
            )
        else:
            row = AIChatSession(
                id=int(body.session_id),
                family_id=int(family_id),
                user_id=int(body.user_id) if body.user_id else None,
                agent_id=int(body.agent_id) if body.agent_id else None,
                last_model=body.last_model,
                source=body.source,
                parent_thread_id=body.parent_thread_id,
            )
        db.add(row)
    else:
        if row.family_id != int(family_id):
            raise AppError(ErrorCode.FORBIDDEN)
        row.updated_at = datetime.now(UTC)
        if body.last_model:
            row.last_model = body.last_model
        if body.agent_id and not row.agent_id:
            row.agent_id = int(body.agent_id)
        # parent_thread_id is insert-first: a re-upsert may populate a missing
        # lineage pointer (e.g. a branch row created before the column existed),
        # but an existing lineage is never overwritten — branching is immutable
        # once recorded. Guards against a stray re-upsert silently repointing a
        # branch's parent.
        if body.parent_thread_id and not row.parent_thread_id:
            row.parent_thread_id = body.parent_thread_id
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # Concurrent insert detected — fetch the existing row
        logger.info(
            "[internal] IntegrityError on session upsert for %s, checking existing row",
            body.session_id,
        )
        row = _find_session_row(db, body.session_id)
        if row is None:
            raise
    return {"ok": True}


@router.post("/ai/sessions/{session_id}/summary")
def internal_update_session_summary(
    session_id: str,
    body: SessionSummaryRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    logger.info(
        "[backend] update_session_summary session=%s title=%s summary=%s status=%s model=%s",
        session_id,
        repr(body.title),
        repr(body.summary[:50] if body.summary else None),
        body.status,
        repr(body.model),
    )

    row = _find_session_row(db, session_id)
    if row is None or row.family_id != int(family_id):  # type: ignore[attr-defined]
        raise AppError(ErrorCode.NOT_FOUND)
    if body.summary:
        row.last_message_summary = body.summary[:200]  # type: ignore[attr-defined]
    if body.title:
        # Preserve the existing (auto-generated) title on the first manual
        # rename so the original TitleMiddleware-produced title is never lost.
        if row.title and not row.original_title:
            row.original_title = row.title
        row.title = body.title.strip()[:256]
        logger.info(
            "[backend] updating title for session=%s to %s",
            session_id,
            repr(body.title.strip()[:256]),
        )
    row.status = body.status
    if body.model:
        row.last_model = body.model
    if body.is_pinned is not None:
        row.is_pinned = body.is_pinned
    row.updated_at = datetime.now(UTC)
    db.commit()
    logger.info(
        "[backend] session updated successfully session=%s title=%s",
        session_id,
        repr(row.title),
    )
    return {"ok": True}


@router.post("/ai/reports")
def internal_persist_report(
    body: ReportResultRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """U4 step 7: persist an asset-report result (agent worker → backend).

    The agent worker's ``_run_asset_report_agent`` calls this after step 3
    (json-repair) to store the indicators JSON + step-1 markdown audit path in
    ``ai_reports``. Service-to-service auth via ``verify_agent_token``; the
    family_id from the token scopes the write (defense in depth — the worker
    also passes family_id in its payload path, but the token is the trust root).

    Security-lens Open Question #22 (P0, defense-in-depth): the cache-read path
    (``trigger_generate_events``) re-validates ``report_json`` against the report
    schema + markdown-table check before re-serving. The write path MUST apply
    the same validation — otherwise malformed/LLM-injected output is persisted
    and later re-served from cache, bypassing fresh-generation sanitization. A
    validation failure returns an error so the worker marks the run as error
    rather than persisting unvalidated data.
    """
    from apps.backend.app.services.ai_result_parser import (
        _contains_markdown_table,
        _validate_json,
        _validate_report_data_items,
    )
    from apps.backend.app.services.ai_result_writer import write_report_results

    report_json = body.report_json
    if not (
        isinstance(report_json, dict)
        and _validate_json(report_json, "asset-report")
        and not _contains_markdown_table(report_json)
        and _validate_report_data_items(report_json)
    ):
        logger.warning(
            "[internal_persist_report] rejected unvalidated report_json family=%s",
            family_id,
        )
        raise AppError(ErrorCode.AI_DATA_WRITE_FAILED)

    count = write_report_results(
        int(family_id),
        report_json,
        db,
        markdown_file_path=body.markdown_file_path,
    )
    return {"ok": True, "written": count}


@router.get("/ai/sessions")
def internal_list_sessions(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    agent_id: str | None = Query(default=None),
    source: str | None = Query(default=None),
    sort_by: str = Query(default="updated_at"),
    sort_order: str = Query(default="desc"),
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    from apps.backend.app.models.ai_chat_session import AIChatSession

    q = db.query(AIChatSession).filter(AIChatSession.family_id == int(family_id))
    if agent_id:
        q = q.filter(AIChatSession.agent_id == int(agent_id))
    if source is not None:
        # "chat" is a frontend sentinel for normal chat sessions (source IS NULL).
        if source == "chat":
            q = q.filter(AIChatSession.source.is_(None))
        else:
            q = q.filter(AIChatSession.source == source)
    total = q.count()

    # Build the sort columns. Pinned sessions always surface first, then the
    # requested sort column (defaults to updated_at desc).
    sort_column = {
        "updated_at": AIChatSession.updated_at,
        "created_at": AIChatSession.created_at,
    }.get(sort_by, AIChatSession.updated_at)
    order_col = (
        sort_column.desc() if sort_order.lower() == "desc" else sort_column.asc()
    )

    rows = (
        q.order_by(AIChatSession.is_pinned.desc(), order_col)
        .limit(limit)
        .offset(offset)
        .all()
    )
    return {"sessions": [_session_to_dict(r) for r in rows], "total": total}


@router.get("/ai/sessions/{session_id}")
def internal_get_session(
    session_id: str,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    row = _find_session_row(db, session_id)
    if row is None or row.family_id != int(family_id):  # type: ignore[attr-defined]
        raise AppError(ErrorCode.NOT_FOUND)
    return _session_to_dict(row)  # type: ignore[arg-type]


@router.delete("/ai/sessions/{session_id}")
def internal_delete_session(
    session_id: str,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Delete a session row (agent-facing). Checkpointer cleanup is the caller's responsibility."""
    try:
        family_id_int = int(family_id)
    except ValueError:
        raise AppError(ErrorCode.NOT_FOUND) from None

    row = _find_session_row(db, session_id)
    if row is None or row.family_id != family_id_int:  # type: ignore[attr-defined]
        raise AppError(ErrorCode.NOT_FOUND)
    db.delete(row)
    db.commit()
    return {"ok": True}


@router.get("/prompts/{family_id_path}/chat")
def internal_get_chat_prompt(
    family_id_path: str,
    family_id: str = Depends(verify_agent_token),
):
    """Return family's custom chat system prompt (or null if not set)."""
    if family_id_path != str(family_id):
        raise AppError(ErrorCode.FORBIDDEN, "family_id mismatch")
    from apps.backend.app.services import workspace

    content = workspace.get_chat_prompt(family_id)
    return {"content": content}


@router.get("/users/{user_id}")
def internal_get_user(
    user_id: str,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Get user info by user_id for title generation."""
    try:
        user_id_int = int(user_id)
    except ValueError:
        raise AppError(ErrorCode.NOT_FOUND) from None
    user = db.query(User).filter(User.id == user_id_int).first()
    if user is None or str(user.family_id) != family_id:
        raise AppError(ErrorCode.NOT_FOUND)
    return {
        "user_id": str(user.id),
        "username": user.username,
        "display_name": user.display_name,
        "family_id": str(user.family_id),
    }


# ── System-level internal auth (no X-Family-Id) ──────────────────────────────

logger = get_logger(__name__)


def verify_system_token(
    authorization: str = Header(..., alias="Authorization"),
) -> bool:
    """验证 system-level JWT token (无 X-Family-Id)。

    仅供 scheduler_worker 等系统级调用使用，不涉及特定家庭上下文。
    仅支持 JWT system token 格式。
    """
    if not authorization.startswith("Bearer "):
        raise AppError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, details="Invalid system token format"
        )

    token = authorization[7:]

    import jwt as pyjwt
    from jwt.exceptions import PyJWTError

    from apps.backend.app.auth.deps import ALGORITHM
    from apps.backend.app.config import settings as app_settings

    try:
        payload = pyjwt.decode(token, app_settings.SECRET_KEY, algorithms=[ALGORITHM])
    except pyjwt.ExpiredSignatureError:
        raise AppError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, details="System token expired"
        ) from None
    except PyJWTError:
        raise AppError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, details="Invalid system token"
        ) from None

    if payload.get("type") != "system":
        raise AppError(ErrorCode.AUTH_INVALID_CREDENTIALS, details="Invalid token type")

    return True


@router.get("/ai/enabled-families")
def internal_get_enabled_families(
    db: Session = Depends(get_db),
    _auth: bool = Depends(verify_system_token),
):
    """返回所有已开启 AI 功能的家庭 ID 列表（定时任务使用）。

    系统级端点，不使用 verify_agent_token：跨家庭枚举没有单一租户上下文，
    与 scheduler_worker 的系统级调用一致，使用 system token 鉴权。
    """
    from apps.backend.app.models.family import Family

    rows = db.query(Family.id).filter(Family.ai_enabled.is_(True)).all()
    # EnvelopeResponse cannot infer key names for bare int list items; serialize
    # Snowflake IDs explicitly so the agent never receives numeric IDs.
    return [str(r.id) for r in rows]


@router.post("/ai/auto-generate-reports")
async def auto_generate_reports(
    _auth: bool = Depends(verify_system_token),
    db: Session = Depends(get_db),
):
    """定时任务触发：为符合条件的家庭自动生成资产报告。

    条件：
    1. Family.report_auto_generate_enabled == True
    2. Family.ai_enabled=true（AI 功能已开启）
    3. 最近 1 小时内没有已完成的报告
    4. 没有正在运行中的 AI 任务

    对每个符合条件的家庭，创建 session + task 并触发 agent 生成。
    """
    from apps.backend.app.models.ai_report import AIReport
    from apps.backend.app.services.agent_client import AgentClient
    from apps.backend.app.services.ai_task_service import AITaskService
    from apps.backend.app.services.chat_session import (
        ChatSessionService,
    )
    from apps.backend.app.services.finance_coach_cache import SKILL_TTL
    from packages.db.models.family import Family

    report_ttl = SKILL_TTL["asset-report"]

    # 1. 找到 report_auto_generate_enabled=True 的家庭
    auto_families = (
        db.query(Family.id).filter(Family.report_auto_generate_enabled).all()
    )
    family_ids = [f.id for f in auto_families]

    if not family_ids:
        return {"triggered": 0, "skipped": 0, "message": "没有开启自动生成的家庭"}

    # 2. 过滤出 Family.ai_enabled=true 的家庭
    from apps.backend.app.models.family import Family

    ai_enabled_ids = set(
        r.id
        for r in db.query(Family.id)
        .filter(
            Family.id.in_(family_ids),
            Family.ai_enabled.is_(True),
        )
        .all()
    )

    eligible_ids = [fid for fid in family_ids if fid in ai_enabled_ids]
    if not eligible_ids:
        return {"triggered": 0, "skipped": 0, "message": "没有 AI 功能开启的家庭"}

    triggered = 0
    skipped = 0
    now = datetime.now(UTC)

    for fid in eligible_ids:
        # 3. 检查是否有 1 小时内的报告
        latest_report = (
            db.query(AIReport)
            .filter(
                AIReport.family_id == fid,
                AIReport.status == "completed",
            )
            .order_by(AIReport.generated_at.desc())
            .first()
        )
        if (
            latest_report is not None
            and latest_report.generated_at is not None
            and (now - latest_report.generated_at) < report_ttl
        ):
            skipped += 1
            continue

        # 4. 检查是否有运行中的任务
        running = AITaskService.get_any_running_task(fid, db)
        if running:
            skipped += 1
            continue

        # 5. 找到家庭 owner 作为执行用户
        owner = (
            db.query(User)
            .filter(User.family_id == fid, User.role == UserRole.OWNER, User.is_active)
            .first()
        )
        if not owner:
            skipped += 1
            continue

        # 6. 创建 session + task 并触发 agent
        try:
            session = await ChatSessionService.create_session(
                family_id=fid,
                user_id=owner.id,
                db=db,
                source="asset-report",
            )
            task = AITaskService.create_task(
                family_id=fid,
                skill_id="asset-report",
                session_id=session.id,
                db=db,
            )

            # Fire-and-forget: 调用 agent 启动 pipeline
            # on_disconnect="continue" 确保即使 HTTP 连接断开，agent 仍继续运行
            agent_client = AgentClient(fid, owner.id, timeout=30.0)
            try:
                await agent_client.post(
                    f"/internal/gateway/runs/asset-report/{session.id}",
                    json={
                        "family_id": str(fid),
                        "user_id": str(owner.id),
                        "language": owner.language,
                        "on_disconnect": "continue",
                    },
                )
            except Exception as agent_err:
                logger.warning(
                    "[auto-report] agent call failed family=%s task=%s err=%s",
                    fid,
                    task.id,
                    agent_err,
                )
                # Agent call 失败但 task 已创建，agent 侧可能有其他触发路径

            triggered += 1
            logger.info("[auto-report] triggered family=%s task=%s", fid, task.id)
        except Exception:
            logger.exception("[auto-report] failed for family=%s", fid)
            skipped += 1

    return {"triggered": triggered, "skipped": skipped}


# ---------------------------------------------------------------------------
# Literacy weekly report — internal endpoints for agent scheduler
# ---------------------------------------------------------------------------


@router.get("/literacy-reports/children")
def internal_get_literacy_children(
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Return children in the family for literacy report generation.

    Called by agent scheduler cron job. Uses X-Family-Id from verify_agent_token.
    """
    children = (
        db.query(User)
        .filter(
            User.family_id == int(family_id),
            User.role == UserRole.CHILD,
            User.is_active == True,  # noqa: E712
        )
        .all()
    )
    return [{"child_id": str(c.id), "display_name": c.display_name} for c in children]


@router.post("/literacy-report/generate")
async def internal_generate_literacy_report(
    child_id: str = Query(..., description="Child user ID"),
    force: bool = Query(True),
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Generate literacy report for a child — internal scheduler trigger.

    Mirrors /ai/literacy-report/generate but uses verify_agent_token instead of JWT.
    """
    from datetime import date

    from apps.backend.app.services.literacy_report import _sunday_of
    from apps.backend.app.services.literacy_report_service import (
        generate_literacy_report,
    )

    try:
        cid = int(child_id)
    except (ValueError, TypeError):
        raise AppError(
            ErrorCode.VALIDATION_ERROR,
            details=f"无效的 child_id: {child_id}",
        ) from None

    child = (
        db.query(User)
        .filter(
            User.id == cid,
            User.family_id == int(family_id),
            User.role == UserRole.CHILD,
        )
        .first()
    )
    if child is None:
        raise AppError(ErrorCode.AUTH_CHILD_NOT_FOUND)

    owner = (
        db.query(User)
        .filter(
            User.family_id == int(family_id),
            User.role == UserRole.OWNER,
            User.is_active == True,  # noqa: E712
        )
        .first()
    )
    if owner is None:
        raise AppError(ErrorCode.FAMILY_NO_ACTIVE_MEMBERS)

    week_start = _sunday_of(date.today())
    report = await generate_literacy_report(
        db,
        family_id=int(family_id),
        child_id=cid,
        week_start=week_start,
        user_id=owner.id,
        force=force,
    )

    if report is None:
        return {"status": "error", "week_start": week_start.isoformat()}

    return {
        "status": "ready",
        "week_start": report.week_start.isoformat()
        if report.week_start
        else week_start.isoformat(),
        "generated_at": report.generated_at.isoformat()
        if report.generated_at
        else None,
    }


# ---------------------------------------------------------------------------
# AI Task Callbacks — agent reports progress/completion/failure (U9)
# ---------------------------------------------------------------------------


@router.post("/tasks/{task_id}/progress")
def internal_task_progress(
    task_id: str,
    body: TaskProgressRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Update AITask.progress JSON field.

    Agent calls this endpoint during execution to report progress updates
    (step, steps_completed, status, etc.). Size limit enforced by schema validator.
    Only updates tasks in running/post_processing state (idempotent on terminal tasks).
    """
    from packages.db.models.ai_task import AITask

    # Verify task belongs to this family (tenant isolation)
    task = (
        db.query(AITask)
        .filter(AITask.id == int(task_id), AITask.family_id == int(family_id))
        .first()
    )
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    # Guard: only update progress on active tasks (not terminal states)
    if task.status not in ("running", "post_processing"):
        return {"ok": True, "task_id": task_id, "skipped": "task_not_active"}

    # Update progress field
    task.progress = body.progress
    db.commit()

    return {"ok": True, "task_id": task_id}


@router.post("/tasks/{task_id}/complete")
def internal_task_complete(
    task_id: str,
    body: TaskCompleteRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Mark task as completed.

    Optionally stores result_summary in progress field. Idempotent: calling
    on an already-completed task returns success without error.
    """
    from apps.backend.app.services.ai_task_service import AITaskService

    # Verify task belongs to this family (tenant isolation)
    task = AITaskService.get_task_by_id(int(task_id), int(family_id), db)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    # Store result_summary in progress if provided
    if body.result_summary:
        task.progress = {"result_summary": body.result_summary}

    # Mark as completed (idempotent)
    AITaskService.complete_task(int(task_id), db)

    # Notification: AI task completion
    try:
        from apps.backend.app.models.ai_chat_session import AIChatSession
        from apps.backend.app.services.notification.dispatcher import (
            notify_ai_task_complete,
        )

        task_type = task.skill_id or task.capability or "unknown"
        task_title = task.progress.get("result_summary") if task.progress else None
        if not task_title:
            # Fall back to session title when available
            if task.session_id:
                session = (
                    db.query(AIChatSession)
                    .filter(AIChatSession.id == task.session_id)
                    .first()
                )
                task_title = (
                    session and (session.title or session.original_title)
                ) or task_type
        else:
            task_title = task_title[:100]  # truncate to avoid oversized payload

        if task_title:
            notify_ai_task_complete(db, int(family_id), task_type, task_title)
    except Exception:
        pass  # notification failure must never block task completion

    return {"ok": True, "task_id": task_id, "status": "completed"}


@router.post("/tasks/{task_id}/fail")
def internal_task_fail(
    task_id: str,
    body: TaskFailRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Mark task as failed with error message.

    Error message truncated to 500 characters by schema validator.
    """
    from apps.backend.app.services.ai_task_service import AITaskService

    # Verify task belongs to this family (tenant isolation)
    task = AITaskService.get_task_by_id(int(task_id), int(family_id), db)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    # Mark as failed
    AITaskService.fail_task(int(task_id), body.error_message, db)

    return {"ok": True, "task_id": task_id, "status": "failed"}


@router.post("/tasks/{task_id}/heartbeat")
def internal_task_heartbeat(
    task_id: str,
    body: TaskHeartbeatRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Renew worker lease heartbeat for dead-worker detection.

    Updates lease_expires_at to now + 120s (or custom expires_at if provided).
    """
    from apps.backend.app.services.ai_task_service import AITaskService

    # Verify task belongs to this family (tenant isolation)
    task = AITaskService.get_task_by_id(int(task_id), int(family_id), db)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    # Update lease
    AITaskService.update_lease(int(task_id), int(family_id), db, body.expires_at)

    return {"ok": True, "task_id": task_id}


@router.post("/tasks/{task_id}/cancel")
def internal_task_cancel_confirm(
    task_id: str,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Agent confirms cancellation completed.

    Called by agent after receiving cancel signal from Backend. Backend marks
    AITask.status = cancelled. Idempotent: calling on already-cancelled task
    returns success without error.
    """
    from apps.backend.app.services.ai_task_service import AITaskService

    # Verify task belongs to this family (tenant isolation)
    task = AITaskService.get_task_by_id(int(task_id), int(family_id), db)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    # Mark as cancelled (idempotent)
    if task.status in ("running", "post_processing", "queued"):
        task.status = "cancelled"
        task.completed_at = datetime.now(UTC)
        db.commit()

    return {"ok": True, "task_id": task_id, "status": "cancelled"}


@router.post("/tasks/{task_id}/checkpoint")
def internal_task_checkpoint(
    task_id: str,
    body: TaskCheckpointRequest,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Store the last checkpoint ID for checkpoint-based resume.

    Agent calls this after stream completion to persist the latest
    LangGraph checkpoint ID on the AITask row. Idempotent.
    """
    from apps.backend.app.services.ai_task_service import AITaskService

    ok = AITaskService.update_checkpoint_id(
        int(task_id), int(family_id), body.checkpoint_id, db
    )
    if not ok:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    return {"ok": True, "task_id": task_id}


@router.get("/tasks/{task_id}/info")
def internal_task_info(
    task_id: str,
    family_id: str = Depends(verify_agent_token),
    db: Session = Depends(get_db),
):
    """Get task status and checkpoint info for auto-resume detection.

    Returns status and last_checkpoint_id so the agent can decide whether
    to auto-resume from a previous failure.
    """
    from apps.backend.app.services.ai_task_service import AITaskService

    task = AITaskService.get_task_by_id(int(task_id), int(family_id), db)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Task not found")

    return {
        "status": task.status,
        "last_checkpoint_id": task.last_checkpoint_id,
        "skill_id": task.skill_id,
    }


# ---------------------------------------------------------------------------
# Scheduled task execution — internal endpoint for scheduler_worker
# ---------------------------------------------------------------------------


class ScheduledTaskExecuteRequest(BaseModel):
    task_id: int


@router.post("/ai/scheduled-tasks/execute")
async def execute_scheduled_task(
    payload: ScheduledTaskExecuteRequest,
    _auth: bool = Depends(verify_system_token),
    db: Session = Depends(get_db),
):
    """Execute a scheduled task by task_id.

    Called by scheduler_worker when a task is due. Reads skill_id from the DB
    (not request body) to prevent white-list bypass. Dispatches based on skill_id:
    - asset-report: creates session + task, fires agent gateway (fire-and-forget)
    - literacy-weekly-report: generates reports for all children in the family

    Returns execution result (triggered count, skill_id).
    """
    from packages.db.models.family import Family
    from packages.db.models.scheduled_task import ScheduledTask

    task = db.query(ScheduledTask).filter(ScheduledTask.id == payload.task_id).first()
    if not task:
        raise AppError(ErrorCode.SCHEDULED_TASK_NOT_FOUND)
    if not task.is_enabled:
        raise AppError(ErrorCode.SCHEDULED_TASK_DISABLED)

    skill_id = task.skill_id
    family_id = task.family_id

    family = db.query(Family).filter(Family.id == family_id).first()
    if not family or not family.ai_enabled:
        raise AppError(ErrorCode.AI_NOT_ENABLED)

    owner = (
        db.query(User)
        .filter(
            User.family_id == family_id,
            User.role == UserRole.OWNER,
            User.is_active.is_(True),
        )
        .first()
    )
    if not owner:
        raise AppError(ErrorCode.FAMILY_NO_ACTIVE_MEMBERS)

    if skill_id == "asset-report":
        triggered = await _execute_asset_report(db, family_id, owner)
    elif skill_id == "literacy-weekly-report":
        triggered = await _execute_literacy_report(db, family_id, owner)
    elif skill_id == "statement-import":
        triggered = _execute_statement_import(db, family_id, owner)
    else:
        raise AppError(ErrorCode.SCHEDULED_TASK_SKILL_INVALID)

    return {"status": "triggered", "skill_id": skill_id, "triggered": triggered}


def _execute_statement_import(db: Session, family_id: int, owner: User) -> int:
    """Stage one statement for the family, or do nothing.

    The consent gate lives in the service, so a family that has not opted in
    or has revoked consent produces no draft at all.
    """
    from apps.backend.app.services.statement_import import collect_and_stage

    result = collect_and_stage(db, family_id, owner.id)
    staged = bool(result.get("staged"))
    # An unbalanced statement still writes an isolation review, and the
    # review is flushed, not committed. Commit it too — otherwise the
    # session closes and the row the balance gate produced is lost.
    if staged or result.get("isolation_review_id"):
        db.commit()
    if not staged:
        logger.info(
            "[scheduled-task] statement-import skipped family=%s reason=%s",
            family_id,
            result.get("reason"),
        )
        return 0

    logger.info(
        "[scheduled-task] statement-import staged family=%s draft=%s",
        family_id,
        result.get("draft_id"),
    )
    return 1


async def _execute_asset_report(db: Session, family_id: int, owner: User) -> int:
    from apps.backend.app.services.agent_client import AgentClient
    from apps.backend.app.services.ai_task_service import AITaskService
    from apps.backend.app.services.chat_session import ChatSessionService

    session = await ChatSessionService.create_session(
        family_id=family_id,
        user_id=owner.id,
        db=db,
        source="asset-report",
    )
    task = AITaskService.create_task(
        family_id=family_id,
        skill_id="asset-report",
        session_id=session.id,
        db=db,
    )

    agent_client = AgentClient(family_id, owner.id, timeout=30.0)
    try:
        response = await agent_client.post(
            f"/internal/gateway/runs/asset-report/{session.id}",
            json={
                "family_id": str(family_id),
                "user_id": str(owner.id),
                "language": owner.language,
                "on_disconnect": "continue",
            },
        )
        failed = response.status_code >= 400
        failure_reason = f"agent gateway returned {response.status_code}"
    except Exception as e:
        failed = True
        failure_reason = f"agent trigger failed: {type(e).__name__}"

    if failed:
        # Both rows are already committed at this point, so an unhandled failure
        # leaves an AITask stuck in 'running' forever and an empty chat session
        # the owner can open. Mirror ai_report.py:326-335, which fails the task
        # before surfacing the error.
        AITaskService.fail_task(task.id, failure_reason, db)
        raise AppError(
            ErrorCode.SCHEDULED_TASK_EXECUTE_FAILED,
            details=failure_reason,
        )

    logger.info("[scheduled-task] triggered asset-report family=%s", family_id)
    return 1


async def _execute_literacy_report(db: Session, family_id: int, owner: User) -> int:
    from datetime import date

    from apps.backend.app.services.literacy_report import _sunday_of
    from apps.backend.app.services.literacy_report_service import (
        generate_literacy_report,
    )

    children = (
        db.query(User)
        .filter(
            User.family_id == family_id,
            User.role == UserRole.CHILD,
            User.is_active.is_(True),
        )
        .all()
    )

    if not children:
        logger.info("[scheduled-task] literacy-report: no active children family=%s", family_id)
        return 0

    week_start = _sunday_of(date.today())
    triggered = 0
    failures = 0

    for child in children:
        try:
            report = await generate_literacy_report(
                db,
                family_id=family_id,
                child_id=child.id,
                week_start=week_start,
                user_id=owner.id,
                force=False,
            )
            if report is not None:
                triggered += 1
                logger.info(
                    "[scheduled-task] literacy-report generated child=%s family=%s",
                    child.id,
                    family_id,
                )
            else:
                failures += 1
        except Exception as e:
            logger.warning(
                "[scheduled-task] literacy-report failed child=%s family=%s err=%s",
                child.id,
                family_id,
                e,
            )
            failures += 1

    if triggered == 0 and failures > 0:
        raise AppError(
            ErrorCode.SCHEDULED_TASK_EXECUTE_FAILED,
            details=f"literacy-report: all {failures} child dispatch(es) failed",
        )

    return triggered
