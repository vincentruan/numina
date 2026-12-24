"""Consent lease domain service.

Owns the lease lifecycle (grant / revoke / expire), the gate the periodic
import path must pass, per-lease credential wrapping, the append-only consent
audit, and the privacy-minimal model payload builder.

Every function takes a ``Session``; callers own the session lifecycle. Nothing
here creates ``SessionLocal()``, imports an ``apps.*`` module, or calls another
domain subpackage.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from packages.core.settings import settings
from packages.db.models.consent_lease import (
    COST_TAGS,
    ConsentLease,
    ConsentLeaseStatus,
    ConsentStatementRecord,
)
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.audit import append_consent_audit
from packages.domain.consent.crypto import (
    ConsentCryptoError,
    generate_wrapping_key,
    protect_wrapping_key,
    rewrap_wrapping_key,
    unprotect_wrapping_key,
    wrap_token,
)
from packages.domain.consent.crypto import unwrap_token as _unwrap_token

__all__ = [
    "FORBIDDEN_MODEL_FIELDS",
    "MINIMAL_MODEL_FIELDS",
    "ConsentAgreementMismatch",
    "ConsentError",
    "ConsentNotAllowed",
    "ConsentScopeError",
    "LeaseGateResult",
    "build_minimal_classification_payload",
    "default_lease_expiry",
    "evaluate_gate",
    "expire_lapsed_leases",
    "expire_lease",
    "grant_lease",
    "parse_scope",
    "record_statement_hash",
    "revalidate_gate",
    "rotate_consent_kek",
    "revoke_lease",
    "unwrap_lease_token",
]

# Fields the classification request may carry. Nothing else is sent to a model.
MINIMAL_MODEL_FIELDS: tuple[str, ...] = (
    "sha256_hash",
    "amount",
    "currency",
    "merchant",
    "transaction_date",
    "category_hint",
)

# Fields that must never reach a model request.
FORBIDDEN_MODEL_FIELDS: frozenset[str] = frozenset(
    {
        "filename",
        "source_filename",
        "sender",
        "from",
        "to",
        "subject",
        "email_headers",
        "body",
        "content",
        "raw",
        "attachment",
        "attachment_bytes",
        "parsed_text",
        "token",
        "oauth_token",
        "wrapped_token",
    }
)

_HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")


class ConsentError(RuntimeError):
    """Base class for consent-lease failures."""


class ConsentNotAllowed(ConsentError):
    """The request would leave the read-only consent scope."""


class ConsentAgreementMismatch(ConsentError):
    """The agreement version or text hash is not the current one."""


class ConsentScopeError(ConsentError):
    """The scope or a persisted value is malformed."""


@dataclass(frozen=True)
class LeaseGateResult:
    """Outcome of a gate evaluation."""

    allowed: bool
    reason: str
    lease_id: int | None = None
    generation: str | None = None
    scope: dict[str, list[str]] | None = None


def default_lease_expiry(now: datetime | None = None) -> datetime:
    """Default expiry for a new lease; renewal is always explicit."""
    base = now or datetime.now(UTC)
    return base + timedelta(days=settings.CONSENT_LEASE_DEFAULT_DAYS)


def parse_scope(scope: dict[str, Any] | str | None) -> dict[str, list[str]]:
    """Normalize a scope into ``{dimension: [values]}``.

    A scope dimension must map to a list of strings, e.g.
    ``{"mailbox_source": ["gmail"], "data_categories": ["statements"]}``.
    """
    if scope is None:
        return {}
    if isinstance(scope, str):
        try:
            scope = json.loads(scope) if scope.strip() else {}
        except json.JSONDecodeError as exc:
            raise ConsentScopeError("授权范围不是合法的 JSON") from exc
    if not isinstance(scope, dict):
        raise ConsentScopeError("授权范围必须是对象")

    normalized: dict[str, list[str]] = {}
    for dimension, values in scope.items():
        if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
            raise ConsentScopeError(f"授权范围维度 {dimension} 必须是字符串列表")
        normalized[str(dimension)] = list(values)
    return normalized


def _scope_covered(
    granted: dict[str, list[str]], requested: dict[str, list[str]]
) -> bool:
    """True when every requested value is granted for its dimension."""
    for dimension, values in requested.items():
        if dimension not in granted:
            return False
        if not set(values).issubset(set(granted[dimension])):
            return False
    return True


def _generation(lease: ConsentLease) -> str:
    """Opaque stamp used to detect a lease that changed mid-run."""
    stamp = lease.updated_at or lease.created_at
    return f"{lease.id}:{stamp.isoformat() if stamp else ''}"


def _find_active_lease(db: Session, family_id: int) -> ConsentLease | None:
    return (
        db.query(ConsentLease)
        .filter(
            ConsentLease.family_id == family_id,
            ConsentLease.status == ConsentLeaseStatus.ACTIVE,
        )
        .order_by(ConsentLease.created_at.desc())
        .first()
    )


def _shred_credentials(lease: ConsentLease) -> None:
    """Drop the wrapped per-lease key; the retained token ciphertext is unrecoverable.

    Deleting the key column is the cryptographic shred. The OAuth token
    ciphertext stays in place so that tests can prove it cannot be decrypted
    even with the original per-lease key once that key has been discarded.
    """
    lease.wrapped_key_ciphertext = None


def grant_lease(
    db: Session,
    *,
    family_id: int,
    user_id: int,
    agreement_version: str,
    agreement_text_hash: str,
    scope: dict[str, Any] | str,
    read_only_oauth_token: str,
    read_only_scope: bool = True,
    now: datetime | None = None,
) -> ConsentLease:
    """Create a new active lease, replacing any existing one atomically.

    Replacing a lease shreds the previous lease's key, so a family never holds
    two usable consents.
    """
    if not read_only_scope:
        raise ConsentNotAllowed("邮箱访问只允许只读范围")
    if agreement_version != CURRENT_AGREEMENT_VERSION:
        raise ConsentAgreementMismatch("协议版本已更新，请重新阅读并同意当前版本")
    if agreement_text_hash != current_agreement_hash():
        raise ConsentAgreementMismatch("协议文本哈希不匹配，请重新阅读并同意当前版本")

    scope_map = parse_scope(scope)
    if not scope_map.get("mailbox_source"):
        raise ConsentScopeError("授权范围必须包含至少一个邮箱来源")

    moment = now or datetime.now(UTC)
    # Expiry is server-assigned (A3); a caller-supplied one could shorten it.
    expiry = default_lease_expiry(moment)
    if expiry <= moment:
        raise ConsentScopeError("到期时间必须晚于当前时间")
    if not read_only_oauth_token:
        raise ConsentNotAllowed("缺少只读邮箱令牌")

    scope_json = json.dumps(scope_map, ensure_ascii=False, sort_keys=True)

    # Compute all key material before any destructive write, so a missing or
    # malformed CONSENT_KEK cannot shred the previous lease without creating a
    # replacement.
    wrapping_key = generate_wrapping_key()
    wrapped_key_ciphertext = protect_wrapping_key(wrapping_key)
    wrapped_token = wrap_token(read_only_oauth_token, wrapping_key)

    previous = _find_active_lease(db, family_id)
    if previous is not None:
        revoke_lease(db, previous.id, now=moment)

    lease = ConsentLease(
        family_id=family_id,
        user_id=user_id,
        agreement_version=agreement_version,
        agreement_text_hash=agreement_text_hash,
        scope_json=scope_json,
        expires_at=expiry,
        status=ConsentLeaseStatus.ACTIVE,
        wrapped_key_ciphertext=wrapped_key_ciphertext,
        wrapped_token=wrapped_token,
        read_only_scope=True,
    )
    db.add(lease)
    db.flush()

    append_consent_audit(
        db,
        family_id=family_id,
        user_id=user_id,
        lease_id=lease.id,
        event_type="consent.granted",
        agreement_version=agreement_version,
        agreement_text_hash=agreement_text_hash,
        scope_json=scope_json,
        expires_at=expiry,
    )
    return lease


def _lease_denial_reason(lease: ConsentLease, moment: datetime) -> str | None:
    """Return the first reason a lease cannot pass the gate, or None if usable."""
    if lease.status != ConsentLeaseStatus.ACTIVE:
        return "not_active"
    if lease.expires_at <= moment:
        return "expired"
    if lease.agreement_version != CURRENT_AGREEMENT_VERSION:
        return "agreement_mismatch"
    if lease.agreement_text_hash != current_agreement_hash():
        return "agreement_mismatch"
    if not lease.read_only_scope:
        return "not_read_only"
    if lease.wrapped_key_ciphertext is None:
        return "shredded"
    try:
        wrapping_key = unprotect_wrapping_key(lease.wrapped_key_ciphertext)
        _unwrap_token(lease.wrapped_token, wrapping_key)
    except ConsentCryptoError:
        return "shredded"
    return None


def evaluate_gate(
    db: Session,
    family_id: int,
    scope: dict[str, Any] | str | None = None,
    *,
    now: datetime | None = None,
) -> LeaseGateResult:
    """Decide whether work may run for this family under its consent lease."""
    moment = now or datetime.now(UTC)
    lease = _find_active_lease(db, family_id)
    if lease is None:
        return LeaseGateResult(False, "no_lease")

    reason = _lease_denial_reason(lease, moment)
    if reason is not None:
        return LeaseGateResult(False, reason)

    granted = parse_scope(lease.scope_json)
    requested = parse_scope(scope)
    if requested and not _scope_covered(granted, requested):
        return LeaseGateResult(False, "out_of_scope")

    return LeaseGateResult(
        True, "ok", lease_id=lease.id, generation=_generation(lease), scope=granted
    )


def revalidate_gate(
    db: Session,
    gate: LeaseGateResult,
    *,
    now: datetime | None = None,
) -> bool:
    """Re-check a previously allowed gate immediately before an irreversible step.

    A revoke or expiry that lands mid-run invalidates the earlier result.
    """
    if not gate.allowed or gate.lease_id is None:
        return False
    moment = now or datetime.now(UTC)
    lease = (
        db.query(ConsentLease)
        .filter(ConsentLease.id == gate.lease_id)
        .populate_existing()
        .first()
    )
    if lease is None:
        return False
    return (
        _lease_denial_reason(lease, moment) is None
        and _generation(lease) == gate.generation
    )


def revoke_lease(
    db: Session, lease_id: int, *, now: datetime | None = None
) -> ConsentLease:
    """Revoke a lease and shred its key. Idempotent."""
    lease = db.query(ConsentLease).filter(ConsentLease.id == lease_id).first()
    if lease is None:
        raise ConsentError("同意租约不存在")
    if lease.status == ConsentLeaseStatus.REVOKED:
        return lease
    if lease.status == ConsentLeaseStatus.EXPIRED:
        raise ConsentError("同意租约已到期，无需撤销")

    moment = now or datetime.now(UTC)
    lease.status = ConsentLeaseStatus.REVOKED
    lease.revoked_at = moment
    _shred_credentials(lease)
    db.flush()

    append_consent_audit(
        db,
        family_id=lease.family_id,
        user_id=lease.user_id,
        lease_id=lease.id,
        event_type="consent.revoked",
        agreement_version=lease.agreement_version,
        agreement_text_hash=lease.agreement_text_hash,
        scope_json=lease.scope_json,
        expires_at=lease.expires_at,
        revoked_at=moment,
    )
    return lease


def expire_lease(db: Session, lease: ConsentLease) -> ConsentLease:
    """Mark a lapsed lease expired and shred its key.

    Expiry is equivalent to revocation for the credential: the wrapped token
    must stop being decryptable either way.
    """
    lease.status = ConsentLeaseStatus.EXPIRED
    _shred_credentials(lease)
    db.flush()

    append_consent_audit(
        db,
        family_id=lease.family_id,
        user_id=lease.user_id,
        lease_id=lease.id,
        event_type="consent.expired",
        agreement_version=lease.agreement_version,
        agreement_text_hash=lease.agreement_text_hash,
        scope_json=lease.scope_json,
        expires_at=lease.expires_at,
    )
    return lease


def expire_lapsed_leases(db: Session, *, now: datetime | None = None) -> int:
    """Expire and shred every active lease past its expiry. Returns the count."""
    moment = now or datetime.now(UTC)
    lapsed = (
        db.query(ConsentLease)
        .filter(
            ConsentLease.status == ConsentLeaseStatus.ACTIVE,
            ConsentLease.expires_at <= moment,
        )
        .all()
    )
    for lease in lapsed:
        expire_lease(db, lease)
    return len(lapsed)


def unwrap_lease_token(db: Session, lease: ConsentLease) -> str:
    """Return the read-only OAuth token, or raise if the key was shredded."""
    if lease.wrapped_key_ciphertext is None:
        raise ConsentCryptoError("同意已失效，邮箱令牌不可恢复")
    wrapping_key = unprotect_wrapping_key(lease.wrapped_key_ciphertext)
    return _unwrap_token(lease.wrapped_token, wrapping_key)


def record_statement_hash(
    db: Session,
    *,
    family_id: int,
    lease_id: int,
    source_filename: str,
    file_hash_sha256: str,
    cost_tag: str,
    destroyed_at: datetime | None = None,
) -> ConsentStatementRecord:
    """Persist only the filename, SHA-256, and cost tag for a processed statement."""
    if cost_tag not in COST_TAGS:
        raise ConsentScopeError("支出分类标签必须逐字使用约定的三个名称")
    if not _HEX_SHA256.match(file_hash_sha256):
        raise ConsentScopeError("文件哈希必须是 64 位十六进制 SHA-256")
    if not source_filename:
        raise ConsentScopeError("缺少账单文件名")

    record = ConsentStatementRecord(
        family_id=family_id,
        lease_id=lease_id,
        source_filename=source_filename,
        file_hash_sha256=file_hash_sha256,
        cost_tag=cost_tag,
        destroyed_at=destroyed_at,
    )
    db.add(record)
    db.flush()
    return record


def build_minimal_classification_payload(**fields: Any) -> dict[str, Any]:
    """Build the only payload shape that may be sent to a model.

    Raises if a forbidden field is supplied, and drops anything that is not in
    the minimal whitelist.
    """
    leaked = FORBIDDEN_MODEL_FIELDS.intersection(fields)
    if leaked:
        raise ConsentScopeError(f"模型请求包含禁止字段: {sorted(leaked)}")
    return {
        name: fields[name]
        for name in MINIMAL_MODEL_FIELDS
        if name in fields and fields[name] is not None
    }


def rotate_consent_kek(
    db: Session,
    *,
    old_kek: str,
    new_kek: str,
    now: datetime | None = None,
) -> int:
    """Re-wrap every live lease key under a new CONSENT_KEK.

    "Live" means status active and not past expiry (KTD1). Revoked, expired,
    and lapsed-but-unswept leases keep their old ciphertext, which the
    discarded KEK can no longer read. Returns the number of leases re-wrapped.
    """
    moment = now or datetime.now(UTC)
    leases = (
        db.query(ConsentLease)
        .filter(
            ConsentLease.status == ConsentLeaseStatus.ACTIVE,
            ConsentLease.expires_at > moment,
            ConsentLease.wrapped_key_ciphertext.is_not(None),
        )
        .all()
    )
    rotated = 0
    for lease in leases:
        ciphertext = lease.wrapped_key_ciphertext
        assert ciphertext is not None
        lease.wrapped_key_ciphertext = rewrap_wrapping_key(
            ciphertext,
            old_kek=old_kek,
            new_kek=new_kek,
        )
        rotated += 1
    db.flush()
    return rotated
