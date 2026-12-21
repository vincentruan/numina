"""Tests for AI internal auth dependencies (verify_agent_token)."""

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from apps.backend.app.auth.ai_deps import _validate_family_exists
from packages.db.models.family import Family
from packages.security.service_auth.agent_jwt import create_agent_token

NUMERIC_FAMILY_ID = "1001"
MISSING_FAMILY_ID = "999999999"


@pytest.fixture
def family(db: Session):
    row = Family(
        id=int(NUMERIC_FAMILY_ID),
        name="Agent Auth Family",
        invite_code="AGNT01",
        created_by=int(NUMERIC_FAMILY_ID),
    )
    db.add(row)
    db.flush()
    return row


def _agent_headers(family_id: str) -> dict:
    return {
        "Authorization": f"Bearer {create_agent_token(family_id)}",
        "X-Family-Id": family_id,
    }


@pytest.mark.parametrize("family_id", ["family-1", "fam-abc", "test-fam", ""])
def test_validate_family_exists_rejects_non_numeric_id(db, family_id):
    """Non-numeric family ids are a client error (404), never a 500."""
    with pytest.raises(HTTPException) as exc_info:
        _validate_family_exists(db, family_id)
    assert exc_info.value.status_code == 404


def test_validate_family_exists_numeric_but_missing(db):
    with pytest.raises(HTTPException) as exc_info:
        _validate_family_exists(db, MISSING_FAMILY_ID)
    assert exc_info.value.status_code == 404


def test_validate_family_exists_accepts_existing_family(db, family):
    _validate_family_exists(db, NUMERIC_FAMILY_ID)


def test_internal_sessions_endpoint_non_numeric_family_id(client):
    """Regression: 'family-1' used to raise ValueError -> 500."""
    resp = client.get(
        "/api/v1/internal/ai/sessions",
        headers=_agent_headers("family-1"),
    )
    assert resp.status_code == 404


def test_internal_agents_by_name_non_numeric_family_id(client):
    """Regression: /internal/ai/agents/by-name/* with 'fam-...' used to 500."""
    resp = client.get(
        "/api/v1/internal/ai/agents/by-name/asset-report",
        headers=_agent_headers("fam-123"),
    )
    assert resp.status_code == 404


def test_internal_sessions_endpoint_numeric_family_id(client, family):
    resp = client.get(
        "/api/v1/internal/ai/sessions",
        headers=_agent_headers(NUMERIC_FAMILY_ID),
    )
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["total"] == 0
