"""Pydantic schemas for the consent lease API.

Responses never include the wrapped OAuth token or the wrapped per-lease key.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel

from apps.backend.app.schemas.base import SnowflakeBase


class AgreementResponse(BaseModel):
    version: str
    text: str
    text_hash: str


class ConsentLeaseResponse(SnowflakeBase):
    id: int
    family_id: int
    user_id: int
    agreement_version: str
    agreement_text_hash: str
    scope: dict[str, list[str]]
    expires_at: datetime
    status: str
    read_only_scope: bool
    revoked_at: datetime | None
    created_at: datetime | None


class ConsentStatusResponse(BaseModel):
    agreement: AgreementResponse
    active: bool
    lease: ConsentLeaseResponse | None


class ConsentGrantRequest(BaseModel):
    agreed: bool
    agreement_version: str
    agreement_text_hash: str
    scope: dict[str, list[str]]
    read_only_oauth_token: str
    read_only_scope: bool = True
    # Rejected by the router: expiry is server-assigned (A3).
    expires_at: datetime | None = None


class ConsentAuditEventResponse(SnowflakeBase):
    id: int
    family_id: int
    user_id: int | None
    lease_id: int | None
    event_type: str
    agreement_version: str | None
    agreement_text_hash: str | None
    scope_json: str | None
    expires_at: datetime | None
    revoked_at: datetime | None
    occurred_at: datetime


class ConsentAuditListResponse(BaseModel):
    items: list[ConsentAuditEventResponse]
    total: int
