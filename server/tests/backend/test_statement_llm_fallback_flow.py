"""Integration tests for the periodic privacy-minimal LLM fallback."""

from datetime import UTC, datetime
from unittest.mock import patch

from apps.backend.app.constants.statement_tags import (
    COST_TAG_INVESTMENT,
    CURRENT_CONSENT_VERSION,
)
from apps.backend.app.models.ai_provider_config import AIProviderConfig
from apps.backend.app.models.family import Family
from apps.backend.app.models.statement_import import StatementImportPreference
from apps.backend.app.models.user import User
from apps.backend.app.services.bank_statement.privacy_projection import (
    PAYLOAD_TOP_LEVEL_KEYS,
    PAYLOAD_TRANSACTION_KEYS,
)
from apps.backend.app.services.statement_fixtures import golden_balanced_statement
from apps.backend.app.services.statement_import import collect_and_stage
from packages.db.models.consent_lease import ConsentAuditEvent
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.service import grant_lease

FAMILY_ID = 8_200_001
USER_ID = 8_200_002


def _grant_consent(db, *, enabled=True, revoked_at=None):
    db.add(
        StatementImportPreference(
            family_id=FAMILY_ID,
            enabled=enabled,
            consent_version=CURRENT_CONSENT_VERSION,
            consented_at=datetime.now(UTC),
            consented_by=USER_ID,
            revoked_at=revoked_at,
        )
    )
    lease = grant_lease(
        db,
        family_id=FAMILY_ID,
        user_id=USER_ID,
        agreement_version=CURRENT_AGREEMENT_VERSION,
        agreement_text_hash=current_agreement_hash(),
        scope={"mailbox_source": ["gmail"], "data_categories": ["statements"]},
        read_only_oauth_token="fixture-readonly-token",
    )
    db.flush()
    return lease


def _configure_llm(db):
    db.add(
        AIProviderConfig(
            family_id=FAMILY_ID,
            name="Test Provider",
            provider="openai",
            api_key_encrypted="encrypted-key",
            model_id="gpt-4o-mini",
            is_active=True,
        )
    )
    db.flush()


class _FakeAsyncClient:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    async def post(self, endpoint, json=None, **kwargs):
        self.calls.append((endpoint, json))
        return self.responses.pop(0)


class _FakeResponse:
    def __init__(self, body):
        self.body = body

    def raise_for_status(self):
        return None

    def json(self):
        return self.body


def _run_batch(db, client=None):
    with patch(
        "apps.backend.app.services.statement_import.collect_statement",
        return_value=golden_balanced_statement(),
    ):
        return collect_and_stage(db, FAMILY_ID, USER_ID, agent_client=client)


class TestPeriodicClassification:
    def test_balanced_statement_uses_closed_payload_and_maps_short_token(self, db):
        db.add(Family(id=FAMILY_ID, name="F", created_by=USER_ID, ai_enabled=True))
        db.add(
            User(
                id=USER_ID,
                family_id=FAMILY_ID,
                username="owner",
                display_name="Owner",
                password_hash="h",
                role="owner",
            )
        )
        db.flush()
        _grant_consent(db)
        _configure_llm(db)
        client = _FakeAsyncClient(
            [
                _FakeResponse(
                    {
                        "results": [
                            {"label": "投资", "confidence": 0.88},
                            {"label": "未知", "confidence": 0.5},
                        ]
                    }
                )
            ]
        )

        result = _run_batch(db, client)

        assert result["staged"] is True
        assert client.calls[0][0] == "/statement/classify"
        payload = client.calls[0][1]
        assert set(payload) == PAYLOAD_TOP_LEVEL_KEYS
        assert set(payload["transactions"][0]) == PAYLOAD_TRANSACTION_KEYS
        assert "星巴克咖啡" not in repr(payload)
        assert "美团外卖" not in repr(payload)
        assert "58.40" not in repr(payload)

        from apps.backend.app.models.draft_import import DraftImport

        draft = db.query(DraftImport).filter_by(family_id=FAMILY_ID).one()
        items = draft.get_parsed_items()
        assert [item["tag"] for item in items[0]["cost_tag"]] == [COST_TAG_INVESTMENT]
        assert items[1]["cost_tag"] == []

    def test_disabled_preference_never_calls_model(self, db):
        db.add(Family(id=FAMILY_ID, name="F", created_by=USER_ID, ai_enabled=True))
        db.flush()
        _grant_consent(db, enabled=False)
        _configure_llm(db)
        client = _FakeAsyncClient([])

        result = _run_batch(db, client)

        assert result["staged"] is False
        assert client.calls == []

    def test_revoked_consent_never_calls_model(self, db):
        db.add(Family(id=FAMILY_ID, name="F", created_by=USER_ID, ai_enabled=True))
        db.flush()
        _grant_consent(db, revoked_at=datetime.now(UTC))
        _configure_llm(db)
        client = _FakeAsyncClient([])

        result = _run_batch(db, client)

        assert result["staged"] is False
        assert client.calls == []

    def test_no_provider_configured_leaves_unknown_without_model(self, db):
        db.add(Family(id=FAMILY_ID, name="F", created_by=USER_ID, ai_enabled=True))
        db.flush()
        _grant_consent(db)
        client = _FakeAsyncClient([])

        result = _run_batch(db, client)

        assert result["staged"] is True
        assert client.calls == []

    def test_blocked_payload_records_audit_event(self, db):
        db.add(Family(id=FAMILY_ID, name="F", created_by=USER_ID, ai_enabled=True))
        db.flush()
        lease = _grant_consent(db)
        _configure_llm(db)
        with patch(
            "apps.backend.app.services.bank_statement.classification.build_projected_payload",
            side_effect=RuntimeError("projection crashed"),
        ):
            result = _run_batch(db, _FakeAsyncClient([]))

        assert result["staged"] is True
        events = (
            db.query(ConsentAuditEvent)
            .filter_by(event_type="consent.statement_llm_blocked", lease_id=lease.id)
            .all()
        )
        assert len(events) >= 1

    def test_unbalanced_statement_never_calls_model(self, db):
        from apps.backend.app.services.statement_fixtures import (
            golden_unbalanced_statement,
        )

        db.add(Family(id=FAMILY_ID, name="F", created_by=USER_ID, ai_enabled=True))
        db.flush()
        _grant_consent(db)
        _configure_llm(db)
        client = _FakeAsyncClient([])
        with patch(
            "apps.backend.app.services.statement_import.collect_statement",
            return_value=golden_unbalanced_statement(),
        ):
            result = collect_and_stage(db, FAMILY_ID, USER_ID, agent_client=client)

        assert result["staged"] is False
        assert client.calls == []
