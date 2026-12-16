"""Dependency-free guard for frontend direct dispatch requests.

The agent gateway uses DeerFlow runtime types, but backend tests and API code
only need the R1 app allowlist. Keeping the guard here lets both callers enforce
the same contract without importing the agent runtime.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from fastapi import HTTPException

__all__ = [
    "BACKEND_ONLY_DISPATCH_APPS",
    "direct_dispatch_error",
    "resolve_direct_dispatch_app",
]

# Apps with a dedicated backend trigger endpoint. Frontend callers must use
# that endpoint instead of dispatching these apps directly.
BACKEND_ONLY_DISPATCH_APPS: frozenset[str] = frozenset(
    {
        "asset-report",
        "import-parse",
        "finance-coach",
        "wish-advice",
        "dashboard-narrative",
        "literacy-weekly-report",
        "learning-tutor",
        "learning-smart-tutor",
        "learning-topic-generator",
    }
)

_REJECT_REASONS: Mapping[str, str] = {
    "asset-report": "报告生成须经由后端触发端点，请勿直连 /runs/stream",
    "import-parse": "导入解析须经由后端 /import/parse-pdf 端点，请勿直连 /runs/stream",
    "finance-coach": "财务教练建议须经由后端 /ai/finance-coach/generate 端点，请勿直连 /runs/stream",
    "wish-advice": "心愿储蓄建议须经由后端 /ai/wish-advice/generate 端点，请勿直连 /runs/stream",
    "dashboard-narrative": "财务叙事须经由后端 /dashboard/narrative 端点，请勿直连 /runs/stream",
    "literacy-weekly-report": "启蒙周报须经由后端触发端点，请勿直连 /runs/stream",
    "learning-tutor": "AI导师须经由后端触发端点，请勿直连 /runs/stream",
    "learning-smart-tutor": "智能解题教师须经由后端触发端点，请勿直连 /runs/stream",
    "learning-topic-generator": "课题方案生成须经由后端触发端点，请勿直连 /runs/stream",
}

_ALLOWED_DISPATCH_APPS: frozenset[str] = frozenset({"numina", *BACKEND_ONLY_DISPATCH_APPS})


def direct_dispatch_error(*, status_code: int, app: str, reason: str) -> HTTPException:
    """Build the HTTPException used by the R1 app allowlist gate."""
    return HTTPException(
        status_code=status_code,
        detail=f"app='{app}' 不允许直连：{reason}",
    )


def resolve_direct_dispatch_app(body: Any, *, internal: bool = False) -> str:
    """Validate the requested app and return the normalized metadata app.

    Internal service-to-service callers bypass the direct-dispatch rejection
    because their backend trigger endpoint already performed auth and
    concurrency gating. Unknown apps are still rejected for every caller.
    """
    body_meta = getattr(body, "metadata", None) or {}
    app = body_meta.get("app", "numina") if isinstance(body_meta, dict) else "numina"

    # LangGraph Platform clients may name the target with ``assistant_id``
    # instead of ``metadata.app`` (or mirror it into metadata). Validate both
    # fields so a browser caller cannot select a backend-only app by using
    # the SDK wire field.
    assistant_id = getattr(body, "assistant_id", None)
    if isinstance(body_meta, dict):
        assistant_id = body_meta.get("assistant_id") or assistant_id

    if not internal and assistant_id in BACKEND_ONLY_DISPATCH_APPS:
        raise direct_dispatch_error(
            status_code=409,
            app=assistant_id,
            reason="须经由后端触发端点，请勿直连 /runs/stream",
        )
    if not internal and app in _REJECT_REASONS:
        raise direct_dispatch_error(
            status_code=409,
            app=app,
            reason=_REJECT_REASONS[app],
        )
    if app not in _ALLOWED_DISPATCH_APPS:
        raise direct_dispatch_error(status_code=400, app=app, reason="未知的 app 值")
    return app
