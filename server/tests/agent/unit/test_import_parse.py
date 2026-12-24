"""Tests for import_parse router (U8).

U8 (Resolved-10): import_parse is refactored from ``orchestrator.dispatch`` to
a stream_run agent (``app="import-parse"``). The router runs
``_run_import_parse_agent`` inline and harvests the ``import-parse.result``
custom event to return sync JSON ``{source, report_date, items}`` (frontend
contract preserved). These tests stub the worker function so no real LLM runs.
"""

from unittest.mock import AsyncMock, patch

import pytest

from packages.core.settings import settings as _core_settings
from packages.security.service_auth.agent_jwt import create_agent_token

_core_settings.SECRET_KEY = "test-secret-key-for-jwt-tests"
VALID_TOKEN = create_agent_token("fam1")


async def _fake_run_publishing_result(payload: dict) -> AsyncMock:
    """Return an AsyncMock for _run_import_parse_agent that publishes the given
    payload as an ``import-parse.result`` custom event on the bridge (mirrors
    what the real worker emits on a successful parse)."""

    async def _fake(
        *,
        bridge,
        run_manager,
        record,
        family_id,
        user_id,
        thread_id,
        graph_input,
        config,
    ):
        await bridge.publish(record.run_id, "metadata", {"run_id": record.run_id})
        await bridge.publish(
            record.run_id, "custom", {"type": "import-parse.result", "payload": payload}
        )
        await bridge.publish(record.run_id, "end", {"status": "complete"})
        await bridge.publish_end(record.run_id)

    return AsyncMock(side_effect=_fake)


@pytest.mark.asyncio
async def test_parse_returns_structured_items():
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    mock_payload = {
        "source": "华泰证券",
        "report_date": "2026-04-01",
        "items": [
            {
                "name": "贵州茅台",
                "asset_type": "financial",
                "category_hint": "股票",
                "current_value": 158000.0,
                "currency": "CNY",
                "quantity": 100,
            }
        ],
    }
    with patch(
        "apps.agent.routers.import_parse._run_import_parse_agent",
        new=await _fake_run_publishing_result(mock_payload),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={"text": "贵州茅台 600519 100股 市值158000元"},
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["source"] == "华泰证券"
    assert data["items"][0]["name"] == "贵州茅台"
    assert data["items"][0]["current_value"] == 158000.0


def test_parse_rejects_invalid_token():
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    client = TestClient(app)
    resp = client.post(
        "/import/parse",
        json={"text": "some text"},
        headers={"X-Agent-Token": "wrong", "X-Family-Id": "fam1"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_parse_returns_empty_items_when_llm_finds_nothing():
    """When the agent emits no import-parse.result event (LLM found nothing
    parseable), the router returns the empty-result fallback (items=[])."""
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    async def _fake_no_result(
        *,
        bridge,
        run_manager,
        record,
        family_id,
        user_id,
        thread_id,
        graph_input,
        config,
    ):
        await bridge.publish(record.run_id, "metadata", {"run_id": record.run_id})
        # No import-parse.result event — LLM produced no parseable JSON.
        await bridge.publish(record.run_id, "end", {"status": "complete"})
        await bridge.publish_end(record.run_id)

    with patch(
        "apps.agent.routers.import_parse._run_import_parse_agent",
        new=AsyncMock(side_effect=_fake_no_result),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={"text": "这不是金融文档"},
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["items"] == []
    assert data["source"] == ""


@pytest.mark.asyncio
async def test_parse_returns_empty_result_on_agent_exception():
    """If the agent run raises, the router returns the empty-result fallback
    rather than propagating (mirrors the old import_parse_service contract)."""
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    with patch(
        "apps.agent.routers.import_parse._run_import_parse_agent",
        new=AsyncMock(side_effect=RuntimeError("LLM blew up")),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={"text": "贵州茅台 100股"},
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )
    assert resp.status_code == 200
    assert resp.json()["items"] == []


@pytest.mark.asyncio
async def test_parse_times_out_and_returns_empty_result():
    """P2 #14: a hanging agent run is bounded by IMPORT_PARSE_TIMEOUT_SECONDS.

    When ``_run_import_parse_agent`` exceeds the timeout, the router returns the
    empty-result fallback — instead of hanging forever and leaving an orphaned
    run after the backend's 120s httpx timeout disconnects. The timeout cancels
    the agent coroutine (``asyncio.timeout`` raises ``TimeoutError``); the
    router maps that to the empty-result contract.
    """
    import asyncio as _asyncio

    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    async def _fake_hang(
        *,
        bridge,
        run_manager,
        record,
        family_id,
        user_id,
        thread_id,
        graph_input,
        config,
    ):
        # Simulate a hanging LLM call: sleep well past the (patched) timeout.
        # The router's ``asyncio.timeout`` cancels this coroutine.
        await _asyncio.sleep(30)

    with (
        patch(
            "apps.agent.routers.import_parse._run_import_parse_agent",
            new=AsyncMock(side_effect=_fake_hang),
        ),
        patch("apps.agent.app.config.settings.IMPORT_PARSE_TIMEOUT_SECONDS", 0.05),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={"text": "贵州茅台 100股"},
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )
    assert resp.status_code == 200
    assert resp.json()["items"] == []


@pytest.mark.asyncio
async def test_parse_with_image_paths_injects_view_image_hint_and_reuses_thread_id():
    """C 方案（vision）：backend 传 thread_id + image_paths 时，agent router
    复用该 thread_id（PNG 已落其沙箱 uploads/）并把 image_paths 提示注入
    user message（引导 LLM 先 view_image 读图）。"""
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    captured: dict = {}

    async def _fake_capture(
        *,
        bridge,
        run_manager,
        record,
        family_id,
        user_id,
        thread_id,
        graph_input,
        config,
    ):
        captured["thread_id"] = thread_id
        captured["content"] = graph_input["messages"][-1]["content"]
        await bridge.publish(
            record.run_id,
            "custom",
            {
                "type": "import-parse.result",
                "payload": {"source": "", "report_date": None, "items": []},
            },
        )
        await bridge.publish(record.run_id, "end", {"status": "complete"})

    supplied_thread_id = "importparse-thread-supplied123"
    with patch(
        "apps.agent.routers.import_parse._run_import_parse_agent",
        new=AsyncMock(side_effect=_fake_capture),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={
                "text": "文档文本",
                "thread_id": supplied_thread_id,
                "image_paths": ["/mnt/user-data/uploads/page_1.png"],
            },
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )
    assert resp.status_code == 200
    # thread_id 复用 backend 传入的（沙箱 PNG 已落该 thread）
    assert captured["thread_id"] == supplied_thread_id
    # image_paths 提示注入 user message
    assert "/mnt/user-data/uploads/page_1.png" in captured["content"]
    assert "view_image" in captured["content"]


@pytest.mark.asyncio
async def test_inline_images_ocr_without_sandbox_and_purge_checkpoint():
    """Zero-disk arm (a): images_b64 is OCR'd inline (no image_paths/view_image
    hint) and the single-use run's checkpoint is deleted afterwards."""
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    captured: dict = {}

    async def _fake_capture(
        *,
        bridge,
        run_manager,
        record,
        family_id,
        user_id,
        thread_id,
        graph_input,
        config,
    ):
        captured["content"] = graph_input["messages"][-1]["content"]
        captured["thread_id"] = thread_id
        await bridge.publish(
            record.run_id,
            "custom",
            {
                "type": "import-parse.result",
                "payload": {"source": "", "report_date": None, "items": []},
            },
        )
        await bridge.publish(record.run_id, "end", {"status": "complete"})

    class _FakeCheckpointer:
        def __init__(self):
            self.deleted: list[str] = []

        async def adelete_thread(self, thread_id: str) -> None:
            self.deleted.append(thread_id)

    fake_checkpointer = _FakeCheckpointer()
    ocr_mock = AsyncMock(return_value="2026-11-03 -58.40 星巴克咖啡")

    with (
        patch("apps.agent.routers.import_parse._ocr_inline_images", new=ocr_mock),
        patch(
            "apps.agent.routers.import_parse._run_import_parse_agent",
            new=AsyncMock(side_effect=_fake_capture),
        ),
        patch(
            "apps.agent.routers.threads.get_checkpointer",
            return_value=fake_checkpointer,
        ),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={
                "text": "",
                "images_b64": ["ZmFrZS1qcGVn", "ZmFrZS1qcGVnLTI="],
            },
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )

    assert resp.status_code == 200
    ocr_mock.assert_awaited_once()
    assert ocr_mock.await_args.args[0] == ["ZmFrZS1qcGVn", "ZmFrZS1qcGVnLTI="]
    assert "2026-11-03 -58.40 星巴克咖啡" in captured["content"]
    assert "view_image" not in captured["content"]
    # The raw base64 page payload must never be persisted into the run input.
    assert "ZmFrZS1qcGVn" not in captured["content"]
    assert fake_checkpointer.deleted == [captured["thread_id"]]


@pytest.mark.asyncio
async def test_ocr_inline_images_calls_vision_model_with_base64():
    from apps.agent.routers.import_parse import _ocr_inline_images

    class _FakeBackend:
        def __init__(self, family_id: str):
            self.family_id = family_id

        async def get_family_ai_config(self):
            return {"providers": [{"config_id": "1"}]}

    class _FakeLLM:
        def __init__(self):
            self.calls: list[tuple] = []

        async def complete_vision(self, prompt, image_data, max_tokens=512):
            self.calls.append((prompt, image_data, max_tokens))
            return f"text-{image_data}"

    fake_llm = _FakeLLM()

    with (
        patch("apps.agent.core.backend_client.BackendClient", _FakeBackend),
        patch(
            "apps.agent.services.orchestrator._select_stream_run_provider",
            return_value={
                "ai_provider": "openai",
                "api_key": "k",
                "ai_model_id": "m",
                "ai_vision_model_id": "v",
                "ai_base_url": None,
                "timeout_seconds": 30,
            },
        ),
        patch("apps.agent.core.llm.get_llm_client", return_value=fake_llm),
    ):
        text = await _ocr_inline_images(["YWJj", "ZGVm"], "fam1")

    assert text == ""  # non-image base64 is rejected before any model call
    assert fake_llm.calls == []


@pytest.mark.asyncio
async def test_ocr_inline_images_decodes_jpeg_and_joins_pages():
    import base64

    from apps.agent.routers.import_parse import _ocr_inline_images

    jpeg_a = base64.b64encode(b"\xff\xd8\xff\xe0page-a").decode()
    jpeg_b = base64.b64encode(b"\xff\xd8\xff\xe0page-b").decode()

    class _FakeBackend:
        def __init__(self, family_id: str):
            self.family_id = family_id

        async def get_family_ai_config(self):
            return {
                "providers": [
                    {"config_id": "1", "ai_vision_model_id": "vis", "display_order": 1},
                    {
                        "config_id": "2",
                        "circuit_state": "open",
                        "ai_vision_model_id": "v2",
                        "display_order": 0,
                    },
                ]
            }

    class _FakeLLM:
        def __init__(self):
            self.calls: list[tuple] = []

        async def complete_vision(self, prompt, image_data, max_tokens=512):
            self.calls.append((prompt, image_data, max_tokens))
            return f"text-{image_data[:8]}"

    fake_llm = _FakeLLM()

    with (
        patch("apps.agent.core.backend_client.BackendClient", _FakeBackend),
        patch(
            "apps.agent.services.orchestrator._select_stream_run_provider",
            side_effect=AssertionError("vision selector must not be bypassed"),
        ),
        patch("apps.agent.core.llm.get_llm_client", return_value=fake_llm),
    ):
        text = await _ocr_inline_images([jpeg_a, jpeg_b], "fam1")

    assert text.startswith("text-")
    assert len(fake_llm.calls) == 2
    assert [call[1] for call in fake_llm.calls] == [jpeg_a, jpeg_b]


@pytest.mark.asyncio
async def test_caller_supplied_chat_thread_is_not_purged():
    from fastapi.testclient import TestClient

    from apps.agent.app.main import app

    class _FakeCheckpointer:
        def __init__(self):
            self.deleted: list[str] = []

        async def adelete_thread(self, thread_id: str) -> None:
            self.deleted.append(thread_id)

    fake_checkpointer = _FakeCheckpointer()

    async def _fake_run(
        *,
        bridge,
        run_manager,
        record,
        family_id,
        user_id,
        thread_id,
        graph_input,
        config,
    ):
        await bridge.publish(record.run_id, "end", {"status": "complete"})

    with (
        patch(
            "apps.agent.routers.import_parse._run_import_parse_agent",
            new=AsyncMock(side_effect=_fake_run),
        ),
        patch(
            "apps.agent.routers.threads.get_checkpointer",
            return_value=fake_checkpointer,
        ),
    ):
        client = TestClient(app)
        resp = client.post(
            "/import/parse",
            json={"text": "x", "thread_id": "user-chat-thread-123"},
            headers={"X-Agent-Token": VALID_TOKEN, "X-Family-Id": "fam1"},
        )

    assert resp.status_code == 200
    assert fake_checkpointer.deleted == []
