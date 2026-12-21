"""Tests for GET /api/v1/internal/ai/enabled-families.

The weekly literacy cron enumerates AI-enabled families from the agent service.
This endpoint is a cross-family system operation with no tenant context, so it
must accept a ``system`` JWT (like scheduler_worker's ``auto-generate-reports``
and ``scheduled-tasks/execute``) rather than a family-bound ``agent`` token.

Regression: the agent previously sent ``create_agent_token('0')`` with no
``X-Family-Id``, which 422'd (missing header) and would 404 even with the
header (family "0" does not exist).
"""

from apps.backend.app.models.family import Family
from packages.security.service_auth.agent_jwt import (
    create_agent_token,
    create_system_token,
)

BASE = "/api/v1/internal/ai/enabled-families"


def _system_headers() -> dict:
    return {"Authorization": f"Bearer {create_system_token()}"}


def _data(resp) -> list:
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


def _seed_family(db, family_id: int, *, ai_enabled: bool) -> None:
    db.add(
        Family(
            id=family_id,
            name=f"Family {family_id}",
            created_by=family_id,
            ai_enabled=ai_enabled,
        )
    )
    db.commit()


class TestEnabledFamilies:
    def test_returns_only_ai_enabled_families_as_strings(self, client, db):
        _seed_family(db, 1001, ai_enabled=True)
        _seed_family(db, 1002, ai_enabled=False)

        resp = client.get(BASE, headers=_system_headers())

        assert resp.status_code == 200
        # Only the AI-enabled family is returned, and its Snowflake ID is
        # serialized as a string (JS-safe), not a bare int.
        assert _data(resp) == ["1001"]

    def test_no_x_family_id_header_required(self, client, db):
        """A system-token call needs no X-Family-Id header."""
        _seed_family(db, 1001, ai_enabled=True)

        resp = client.get(BASE, headers=_system_headers())

        assert resp.status_code == 200
        assert _data(resp) == ["1001"]

    def test_rejects_agent_token(self, client, db):
        """A family-bound agent token must not enumerate all families."""
        _seed_family(db, 1001, ai_enabled=True)

        resp = client.get(
            BASE,
            headers={
                "Authorization": f"Bearer {create_agent_token('1001')}",
                "X-Family-Id": "1001",
            },
        )

        assert resp.status_code == 401

    def test_rejects_missing_authorization(self, client, db):
        """Authorization is a required header, so FastAPI rejects it up front."""
        _seed_family(db, 1001, ai_enabled=True)

        resp = client.get(BASE)

        assert resp.status_code == 422

    def test_empty_when_no_families_enabled(self, client, db):
        resp = client.get(BASE, headers=_system_headers())

        assert resp.status_code == 200
        assert _data(resp) == []
