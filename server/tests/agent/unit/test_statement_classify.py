"""Unit tests for the internal statement classification agent endpoint."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from apps.agent.app.main import app
from packages.security.service_auth.agent_jwt import create_agent_token

FAMILY_ID = "8100001"
HEADERS = {
    "X-Family-Id": FAMILY_ID,
    "X-Agent-Token": create_agent_token(FAMILY_ID),
}
VALID_PAYLOAD = {
    "transactions": [
        {
            "merchant_token": "mt_abcdef",
            "amount_bucket": "out_50_200",
            "month": "2026-11",
        }
    ],
    "candidate_labels": ["生存", "投资", "浪费", "未知"],
}


@pytest.fixture(autouse=True)
def _clear_rate_limits():
    import apps.agent.routers.statement_classify as router_mod

    router_mod._family_windows.clear()
    router_mod._user_windows.clear()
    yield
    router_mod._family_windows.clear()
    router_mod._user_windows.clear()


@pytest.fixture()
def client():
    return TestClient(app)


class TestStatementClassify:
    def test_extra_field_rejected(self, client):
        payload = {**VALID_PAYLOAD, "filename": "statement.pdf"}
        resp = client.post("/statement/classify", json=payload, headers=HEADERS)
        assert resp.status_code == 422

    def test_raw_merchant_token_rejected(self, client):
        payload = {
            **VALID_PAYLOAD,
            "transactions": [
                {
                    "merchant_token": "星巴克咖啡",
                    "amount_bucket": "out_50_200",
                    "month": "2026-11",
                }
            ],
        }
        resp = client.post("/statement/classify", json=payload, headers=HEADERS)
        assert resp.status_code == 422

    def test_exact_amount_bucket_rejected(self, client):
        payload = {
            **VALID_PAYLOAD,
            "transactions": [
                {
                    "merchant_token": "mt_abcdef",
                    "amount_bucket": "58.40",
                    "month": "2026-11",
                }
            ],
        }
        resp = client.post("/statement/classify", json=payload, headers=HEADERS)
        assert resp.status_code == 422

    def test_no_provider_returns_empty_results(self, client):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(return_value={"providers": []})
        with patch(
            "apps.agent.routers.statement_classify.BackendClient",
            return_value=backend,
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == []

    def test_all_open_providers_never_call_llm(self, client):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "providers": [
                    {"config_id": "1", "circuit_state": "open", "ai_provider": "openai"}
                ]
            }
        )
        llm = MagicMock()
        llm.ainvoke = AsyncMock()
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ),
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == []
        llm.ainvoke.assert_not_awaited()

    def test_valid_payload_calls_llm_with_bounded_tokens_and_reports_success(
        self, client
    ):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "providers": [
                    {
                        "config_id": "42",
                        "circuit_state": "closed",
                        "ai_provider": "openai",
                        "ai_model_id": "gpt-4o-mini",
                        "api_key": "sk-test",
                    }
                ]
            }
        )
        backend.reset_circuit_success = AsyncMock(return_value={"ok": True})
        llm = MagicMock()
        llm.ainvoke = AsyncMock(
            return_value=SimpleNamespace(
                content=json.dumps(
                    {"results": [{"label": "投资", "confidence": 0.82}]},
                    ensure_ascii=False,
                )
            )
        )
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ) as create_llm,
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == [{"label": "投资", "confidence": 0.82, "labels": [{"label": "投资", "confidence": 0.82}]}]
        assert create_llm.call_args.kwargs["max_tokens"] == 192
        sent = llm.ainvoke.await_args.args[0]
        assert json.dumps(VALID_PAYLOAD, ensure_ascii=False) in sent[1].content
        backend.reset_circuit_success.assert_awaited_once_with("42")

    def test_llm_failure_returns_empty_and_reports_circuit_event(self, client):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "providers": [
                    {
                        "config_id": "42",
                        "circuit_state": "closed",
                        "ai_provider": "openai",
                        "ai_model_id": "gpt-4o-mini",
                        "api_key": "sk-test",
                    }
                ]
            }
        )
        backend.report_circuit_event = AsyncMock(return_value={})
        llm = MagicMock()
        llm.ainvoke = AsyncMock(side_effect=RuntimeError("LLM down"))
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ),
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == []
        backend.report_circuit_event.assert_awaited_once()

    def test_fenced_json_response_parsed(self, client):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "ai_enabled": True,
                "providers": [{"config_id": "42", "circuit_state": "closed"}],
            }
        )
        backend.reset_circuit_success = AsyncMock(return_value={})
        llm = MagicMock()
        llm.ainvoke = AsyncMock(
            return_value=SimpleNamespace(
                content='```json\n{"results": [{"label": "生存", "confidence": 0.9}]}\n```'
            )
        )
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ),
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == [{"label": "生存", "confidence": 0.9, "labels": [{"label": "生存", "confidence": 0.9}]}]

    @pytest.mark.parametrize(
        "content",
        [
            "not json",
            '{"results": []}',
            '{"results": [{"label": "生存成本：体面活着的底线", "confidence": 0.9}]}',
            '{"results": [{"label": "生存", "confidence": true}]}',
            '{"results": [{"label": "生存", "confidence": NaN}]}',
            '{"results": [{"label": "生存", "confidence": 999}]}',
            '{"results": [{"label": "生存", "confidence": -1}]}',
        ],
    )
    def test_malformed_or_invalid_model_output_returns_empty(self, client, content):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "ai_enabled": True,
                "providers": [{"config_id": "42", "circuit_state": "closed"}],
            }
        )
        backend.reset_circuit_success = AsyncMock(return_value={})
        backend.report_circuit_event = AsyncMock(return_value={})
        llm = MagicMock()
        llm.ainvoke = AsyncMock(return_value=SimpleNamespace(content=content))
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ),
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == []

    def test_half_open_success_reports_half_open_result(self, client):
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "ai_enabled": True,
                "providers": [{"config_id": "42", "circuit_state": "half_open"}],
            }
        )
        backend.report_half_open_result = AsyncMock(return_value={})
        backend.reset_circuit_success = AsyncMock(return_value={})
        llm = MagicMock()
        llm.ainvoke = AsyncMock(
            return_value=SimpleNamespace(
                content='{"results": [{"label": "投资", "confidence": 0.82}]}'
            )
        )
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ),
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == [{"label": "投资", "confidence": 0.82, "labels": [{"label": "投资", "confidence": 0.82}]}]
        backend.report_half_open_result.assert_awaited_once_with("42", True)
        backend.reset_circuit_success.assert_not_awaited()

    def test_permanent_auth_error_reported_as_permanent_auth(self, client):
        import httpx

        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(
            return_value={
                "ai_enabled": True,
                "providers": [{"config_id": "42", "circuit_state": "closed"}],
            }
        )
        backend.report_circuit_event = AsyncMock(return_value={})
        request = httpx.Request("POST", "https://provider.example")
        response = httpx.Response(401, request=request)
        llm = MagicMock()
        llm.ainvoke = AsyncMock(
            side_effect=httpx.HTTPStatusError(
                "unauthorized", request=request, response=response
            )
        )
        with (
            patch(
                "apps.agent.routers.statement_classify.BackendClient",
                return_value=backend,
            ),
            patch(
                "apps.agent.services.statement_classify._create_lightweight_llm",
                return_value=llm,
            ),
        ):
            resp = client.post(
                "/statement/classify", json=VALID_PAYLOAD, headers=HEADERS
            )
        assert resp.status_code == 200
        assert resp.json()["results"] == []
        assert backend.report_circuit_event.await_args.args[2] == "permanent_auth"

    def test_auth_missing_token_rejected(self, client):
        resp = client.post("/statement/classify", json=VALID_PAYLOAD)
        assert resp.status_code in (401, 422)

    def test_rate_limit_per_family_and_user(self, client):
        import apps.agent.routers.statement_classify as router_mod

        router_mod._family_windows.clear()
        router_mod._user_windows.clear()
        backend = MagicMock()
        backend.get_family_ai_config = AsyncMock(return_value={"providers": []})
        with patch(
            "apps.agent.routers.statement_classify.BackendClient",
            return_value=backend,
        ):
            statuses = [
                client.post("/statement/classify", json=VALID_PAYLOAD, headers=HEADERS).status_code
                for _ in range(router_mod._RATE_LIMIT_MAX_REQUESTS + 1)
            ]
        assert statuses[: router_mod._RATE_LIMIT_MAX_REQUESTS] == [200] * router_mod._RATE_LIMIT_MAX_REQUESTS
        assert statuses[-1] == 429
        other_family = "8100999"
        other_headers = {
            "X-Family-Id": other_family,
            "X-Agent-Token": create_agent_token(other_family),
            "X-User-Id": "other-user",
        }
        with patch(
            "apps.agent.routers.statement_classify.BackendClient",
            return_value=backend,
        ):
            assert (
                client.post(
                    "/statement/classify", json=VALID_PAYLOAD, headers=other_headers
                ).status_code
                == 200
            )
        router_mod._family_windows.clear()
        router_mod._user_windows.clear()

    @pytest.mark.parametrize(
        "payload",
        [
            {**VALID_PAYLOAD, "counterparty": "星巴克咖啡"},
            {**VALID_PAYLOAD, "transactions": [{"merchant_token": "4111111111111111", "amount_bucket": "out_50_200", "month": "2026-11"}]},
            {**VALID_PAYLOAD, "transactions": [{"merchant_token": "mt_" + "a" * 33, "amount_bucket": "out_50_200", "month": "2026-11"}]},
            {**VALID_PAYLOAD, "transactions": [{"merchant_token": "mt_abcdef", "amount_bucket": "58.40", "month": "2026-11"}]},
            {**VALID_PAYLOAD, "transactions": [{"merchant_token": "mt_abcdef", "amount_bucket": "out_50_200", "month": "2026-13"}]},
            {**VALID_PAYLOAD, "candidate_labels": ["生存成本：体面活着的底线", "投资", "浪费", "未知"]},
        ],
    )
    def test_adversarial_closed_payload_rejected(self, client, payload):
        resp = client.post("/statement/classify", json=payload, headers=HEADERS)
        assert resp.status_code == 422
