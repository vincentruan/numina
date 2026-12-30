"""Consent lease endpoints — the privacy gate for email bill import.

``GET    /consent``        current agreement + this family's lease status
``POST   /consent/grant``  opt in to the current agreement (replaces any lease)
``POST   /consent/revoke`` revoke and shred the active lease
``GET    /consent/audit``  append-only consent audit trail (owner only)

Responses never carry the wrapped OAuth token or the wrapped per-lease key.
"""

from __future__ import annotations

from typing import NoReturn

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from apps.backend.app.auth.deps import require_adult, require_owner
from apps.backend.app.database import get_db
from apps.backend.app.errors import AppError, ErrorCode
from apps.backend.app.models.user import User
from apps.backend.app.schemas.consent import (
    AgreementResponse,
    ConsentAuditEventResponse,
    ConsentAuditListResponse,
    ConsentGrantRequest,
    ConsentLeaseResponse,
    ConsentStatusResponse,
)
from packages.db.models.consent_lease import (
    ConsentAuditEvent,
    ConsentLease,
    ConsentLeaseStatus,
)
from packages.domain.consent import agreement as consent_agreement
from packages.domain.consent.crypto import ConsentCryptoError
from packages.domain.consent.service import (
    ConsentAgreementMismatch,
    ConsentError,
    ConsentNotAllowed,
    ConsentScopeError,
    evaluate_gate,
    grant_lease,
    parse_scope,
    revoke_lease,
)

router = APIRouter(prefix="/consent", tags=["consent"])

# Tokens are wrapped and shredded by the consent lease service; provider-issued
# scope verification happens during the OAuth handshake, so the grant endpoint
# only requires a non-empty read-only token.


def _agreement() -> AgreementResponse:
    return AgreementResponse(
        version=consent_agreement.CURRENT_AGREEMENT_VERSION,
        text=consent_agreement.CURRENT_AGREEMENT_TEXT,
        text_hash=consent_agreement.current_agreement_hash(),
    )


def _active_lease(db: Session, family_id: int) -> ConsentLease | None:
    return (
        db.query(ConsentLease)
        .filter(
            ConsentLease.family_id == family_id,
            ConsentLease.status == ConsentLeaseStatus.ACTIVE,
        )
        .order_by(ConsentLease.created_at.desc(), ConsentLease.id.desc())
        .first()
    )


def _lease_response(lease: ConsentLease) -> ConsentLeaseResponse:
    return ConsentLeaseResponse(
        id=lease.id,
        family_id=lease.family_id,
        user_id=lease.user_id,
        agreement_version=lease.agreement_version,
        agreement_text_hash=lease.agreement_text_hash,
        scope=parse_scope(lease.scope_json),
        expires_at=lease.expires_at,
        status=lease.status,
        read_only_scope=lease.read_only_scope,
        revoked_at=lease.revoked_at,
        created_at=lease.created_at,
    )


def _latest_lease(db: Session, family_id: int) -> ConsentLease | None:
    return (
        db.query(ConsentLease)
        .filter(ConsentLease.family_id == family_id)
        # Snowflake ids are monotonic; the id tiebreaker keeps the "most
        # recent" answer stable when two grants land in the same second.
        .order_by(ConsentLease.created_at.desc(), ConsentLease.id.desc())
        .first()
    )


def _raise_for(exc: Exception) -> NoReturn:
    if isinstance(exc, ConsentAgreementMismatch):
        raise AppError(ErrorCode.CONSENT_AGREEMENT_MISMATCH) from exc
    if isinstance(exc, (ConsentNotAllowed, ConsentScopeError)):
        raise AppError(ErrorCode.CONSENT_SCOPE_INVALID, details=str(exc)) from exc
    if isinstance(exc, ConsentCryptoError):
        raise AppError(ErrorCode.CONSENT_ENCRYPTION_KEY_NOT_CONFIGURED) from exc
    if isinstance(exc, ConsentError):
        raise AppError(ErrorCode.CONSENT_SCOPE_INVALID, details=str(exc)) from exc
    raise AppError(ErrorCode.CONSENT_LEASE_NOT_FOUND) from exc


@router.get("", response_model=ConsentStatusResponse)
def get_consent_status(
    db: Session = Depends(get_db),
    user: User = Depends(require_adult),
) -> ConsentStatusResponse:
    """Return the current agreement and this family's most recent lease."""
    lease = _latest_lease(db, user.family_id)
    active = evaluate_gate(db, user.family_id).allowed
    return ConsentStatusResponse(
        agreement=_agreement(),
        active=active,
        lease=_lease_response(lease) if lease else None,
    )


@router.post("/grant", response_model=ConsentLeaseResponse)
def grant_consent(
    req: ConsentGrantRequest,
    db: Session = Depends(get_db),
    user: User = Depends(require_owner),
) -> ConsentLeaseResponse:
    """Opt in to the current privacy agreement and create a consent lease."""
    if not req.agreed:
        raise AppError(ErrorCode.CONSENT_NOT_AGREED)
    if not req.read_only_scope:
        raise AppError(
            ErrorCode.CONSENT_SCOPE_INVALID, details="邮箱访问只允许只读范围"
        )
    if req.expires_at is not None:
        raise AppError(
            ErrorCode.CONSENT_SCOPE_INVALID,
            details="租约到期时间由服务端设置，不能由请求指定",
        )

    try:
        lease = grant_lease(
            db,
            family_id=user.family_id,
            user_id=user.id,
            agreement_version=req.agreement_version,
            agreement_text_hash=req.agreement_text_hash,
            scope=req.scope,
            read_only_oauth_token=req.read_only_oauth_token,
            read_only_scope=req.read_only_scope,
        )
    except (ConsentError, ConsentCryptoError) as exc:
        _raise_for(exc)

    db.commit()
    db.refresh(lease)
    return _lease_response(lease)


@router.post("/revoke", response_model=ConsentLeaseResponse)
def revoke_consent(
    db: Session = Depends(get_db),
    user: User = Depends(require_owner),
) -> ConsentLeaseResponse:
    """Revoke this family's active lease. The wrapped key is deleted."""
    lease = _active_lease(db, user.family_id)
    if lease is None:
        latest = _latest_lease(db, user.family_id)
        # Idempotent replay of a revoke is fine; an expired lease stays expired.
        if latest is None or latest.status != "revoked":
            raise AppError(ErrorCode.CONSENT_REQUIRED)
        lease = latest

    try:
        revoked = revoke_lease(db, lease.id)
    except (ConsentError, ConsentCryptoError) as exc:
        _raise_for(exc)

    from apps.backend.app.services.scheduled_task import (
        ensure_statement_import_task,
    )

    ensure_statement_import_task(db, family_id=user.family_id, enabled=False)
    db.commit()
    db.refresh(revoked)
    return _lease_response(revoked)


@router.post("/collect", response_model=dict)
def collect_statements_now(
    db: Session = Depends(get_db),
    user: User = Depends(require_owner),
):
    """Run one consent-gated mailbox collection cycle immediately."""
    from apps.backend.app.services.statement_import import (
        collect_and_stage,
        commit_stage_result,
    )

    outcome = commit_stage_result(db, collect_and_stage(db, user.family_id, user.id))
    return {"staged": outcome.staged, "reason": outcome.reason}


@router.get("/audit", response_model=ConsentAuditListResponse)
def list_consent_audit(
    db: Session = Depends(get_db),
    user: User = Depends(require_owner),
) -> ConsentAuditListResponse:
    """List this family's append-only consent audit trail, oldest first."""
    rows = (
        db.query(ConsentAuditEvent)
        .filter(ConsentAuditEvent.family_id == user.family_id)
        .order_by(ConsentAuditEvent.occurred_at.asc(), ConsentAuditEvent.id.asc())
        .all()
    )
    return ConsentAuditListResponse(
        items=[ConsentAuditEventResponse.model_validate(row) for row in rows],
        total=len(rows),
    )
