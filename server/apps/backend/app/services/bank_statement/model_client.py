"""Backend caller for the agent's privacy-minimal classification endpoint."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy.orm import Session

from apps.backend.app.models.ai_provider_config import AIProviderConfig
from apps.backend.app.services.bank_statement.classification import (
    classify_transactions,
)
from apps.backend.app.services.statement_zero_disk import (
    AsyncAgentClient,
    _run_agent_call,
)
from packages.core.logging import get_logger

logger = get_logger(__name__)


def has_configured_llm(db: Session, family_id: int) -> bool:
    """True when the family has an active provider with an encrypted API key."""
    return (
        db.query(AIProviderConfig.id)
        .filter(
            AIProviderConfig.family_id == family_id,
            AIProviderConfig.is_active.is_(True),
            AIProviderConfig.api_key_encrypted.is_not(None),
        )
        .first()
        is not None
    )


def make_model_caller(
    family_id: int,
    user_id: int,
    agent_client: AsyncAgentClient | None = None,
) -> Any:
    """Build a sync callback that sends only the projected payload to the agent."""
    from apps.backend.app.services.agent_client import AgentClient

    client: AsyncAgentClient = agent_client or AgentClient(
        family_id, user_id=user_id, timeout=15.0
    )

    def _call(payload: dict[str, Any]) -> dict[str, Any] | None:
        async def _request() -> dict[str, Any] | None:
            response = await client.post("/statement/classify", json=payload)
            response.raise_for_status()
            body = response.json()
            return body if isinstance(body, dict) else None

        try:
            result = cast("dict[str, Any] | None", _run_agent_call(_request))
            return result if isinstance(result, dict) else None
        except Exception:
            logger.warning("statement classification agent call failed", exc_info=True)
            return None

    return _call


__all__ = [
    "classify_transactions",
    "has_configured_llm",
    "make_model_caller",
]
