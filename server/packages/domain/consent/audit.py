"""Append-only consent audit writer.

Every consent grant, revoke, expiry, and statement-processing event lands in
``consent_audit_events``. That table is the single authoritative audit sink for
this feature: it has no update or delete path and is never touched by the
security-audit retention purge.

Detail must never carry secrets — no OAuth token, no wrapping key, no
attachment content.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from packages.db.models.consent_lease import ConsentAuditEvent

__all__ = ["CONSENT_EVENT_TYPES", "append_consent_audit"]

CONSENT_EVENT_TYPES = frozenset(
    {
        "consent.granted",
        "consent.revoked",
        "consent.expired",
        "consent.statement_processed",
        "consent.statement_llm_blocked",
    }
)


def append_consent_audit(
    db: Session,
    *,
    family_id: int,
    event_type: str,
    user_id: int | None = None,
    lease_id: int | None = None,
    agreement_version: str | None = None,
    agreement_text_hash: str | None = None,
    scope_json: str | None = None,
    expires_at: datetime | None = None,
    revoked_at: datetime | None = None,
) -> ConsentAuditEvent:
    """Append one consent audit row to the caller's session (no commit)."""
    if event_type not in CONSENT_EVENT_TYPES:
        raise ValueError(f"未知的同意审计事件类型: {event_type}")

    event = ConsentAuditEvent(
        family_id=family_id,
        user_id=user_id,
        lease_id=lease_id,
        event_type=event_type,
        agreement_version=agreement_version,
        agreement_text_hash=agreement_text_hash,
        scope_json=scope_json,
        expires_at=expires_at,
        revoked_at=revoked_at,
    )
    db.add(event)
    db.flush()
    return event
