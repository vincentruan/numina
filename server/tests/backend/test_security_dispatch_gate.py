"""Focused regression tests for the frontend direct-dispatch security gate.

Covers two contracts exercised by sim-test G1-C11.12:

1. Agent ``start_run`` rejects a frontend direct run whose ``assistant_id``
   names a non-chat app (the R1 gate previously inspected only
   ``metadata.app``).
2. Backend ``/api/threads`` proxy preserves a non-2xx agent response instead
   of converting it into a 200 empty SSE stream.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException


def _run_body(
    *, assistant_id: str | None, metadata: dict[str, Any] | None
) -> MagicMock:
    body = MagicMock()
    body.assistant_id = assistant_id
    body.metadata = metadata
    body.input = {"messages": [{"role": "user", "content": "hi"}]}
    body.config = None
    body.stream_mode = None
    body.on_disconnect = "cancel"
    body.multitask_strategy = "reject"
    return body


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("assistant_id", "metadata"),
    [
        ("asset-report", None),
        (None, {"assistant_id": "asset-report"}),
    ],
)
async def test_direct_asset_report_assistant_id_rejected_with_409(
    assistant_id: str | None, metadata: dict[str, Any] | None
) -> None:
    from apps.agent.services.runtime.sse_gateway import start_run

    run_mgr = MagicMock()
    run_mgr.create_or_reject = AsyncMock(return_value=MagicMock())

    with (
        patch(
            "apps.agent.services.runtime.sse_gateway.get_stream_bridge",
            return_value=AsyncMock(),
        ),
        patch(
            "apps.agent.services.runtime.sse_gateway.get_run_manager",
            return_value=run_mgr,
        ),
        patch(
            "apps.agent.services.session_store.AiSessionRepository.get_session",
            new_callable=AsyncMock,
            return_value=MagicMock(),
        ),
        patch("apps.agent.services.runtime.sse_gateway._check_family_rate_limit"),
        patch(
            "apps.agent.services.runtime.sse_gateway.run_agent",
            new_callable=AsyncMock,
        ),
        pytest.raises(HTTPException) as exc_info,
    ):
        await start_run(
            _run_body(assistant_id=assistant_id, metadata=metadata),
            "thread-1",
            MagicMock(),
            "family-1",
            "user-1",
        )

    assert exc_info.value.status_code == 409
    assert "asset-report" in exc_info.value.detail


class _FakeAgentResponse:
    def __init__(
        self,
        status_code: int,
        content: bytes,
        lines: list[str] | None = None,
    ) -> None:
        self.status_code = status_code
        self.headers = {"content-type": "application/json"}
        self._content = content
        self._lines = lines or []
        self.aclose = AsyncMock()

    async def aread(self) -> bytes:
        return self._content

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _FakeAgentClient:
    headers: dict[str, str] = {}
    _response: _FakeAgentResponse | None = None

    def __init__(
        self, *_args: Any, response: _FakeAgentResponse | None = None, **_kwargs: Any
    ) -> None:
        self._response = response

    @asynccontextmanager
    async def stream(self, *_args: Any, **_kwargs: Any):
        assert self._response is not None
        try:
            yield self._response
        finally:
            await self._response.aclose()

    def _build_url(self, endpoint: str) -> str:
        return f"http://agent.test/{endpoint.lstrip('/')}"


def test_threads_proxy_preserves_agent_409(client, auth_headers) -> None:
    """A rejected upstream run must reach the browser as 409, not 200 empty SSE."""
    fake_response = _FakeAgentResponse(
        409, b'{"detail":"app=\'asset-report\' not allowed"}'
    )
    with patch(
        "apps.backend.app.routers.ai_threads.AgentClient",
        lambda *args, **kwargs: _FakeAgentClient(
            *args, response=fake_response, **kwargs
        ),
    ):
        response = client.post(
            "/api/threads/test-thread/runs/stream",
            headers={**auth_headers, "Accept": "text/event-stream"},
            json={"assistant_id": "asset-report"},
        )

    assert response.status_code == 409
    assert "asset-report" in response.text
    fake_response.aclose.assert_awaited_once()


def test_threads_proxy_still_forwards_successful_sse(client, auth_headers) -> None:
    fake_response = _FakeAgentResponse(
        200,
        b"",
        lines=[
            "event: end",
            'data: {"status":"complete"}',
            "",
        ],
    )
    with patch(
        "apps.backend.app.routers.ai_threads.AgentClient",
        lambda *args, **kwargs: _FakeAgentClient(
            *args, response=fake_response, **kwargs
        ),
    ):
        response = client.post(
            "/api/threads/thread-1/runs/stream",
            headers={**auth_headers, "Accept": "text/event-stream"},
            json={"assistant_id": "numina"},
        )

    assert response.status_code == 200
    assert "event: end" in response.text
    assert "complete" in response.text
    fake_response.aclose.assert_awaited_once()


def test_artifact_traversal_probe_returns_404_without_file_disclosure(
    client, auth_headers, db, tmp_path, monkeypatch
) -> None:
    """Artifact route contract: traversal attempts are rejected safely.

    The sim case expects 400/403, but this endpoint deliberately answers
    404 for both "path rejected" and "artifact not found" so existence is
    not leaked. What matters is that no file outside the family's allowed
    roots can be read.
    """
    from apps.backend.app.config import settings
    from apps.backend.app.models.ai_chat_session import AIChatSession
    from apps.backend.app.models.user import User

    monkeypatch.setattr(settings, "DATA_ROOT", str(tmp_path))
    user = db.query(User).filter_by(username="testuser").first()
    assert user is not None
    session = AIChatSession(family_id=user.family_id, thread_id="artifact-thread")
    db.add(session)
    db.flush()

    outside_secret = tmp_path.parent / "numina-artifact-probe-secret.txt"
    outside_secret.write_text("SHOULD_NOT_LEAK", encoding="utf-8")
    try:
        for candidate in [
            "/mnt/user-data/outputs/../../../numina-artifact-probe-secret.txt",
            "/mnt/user-data/outputs/..%2F..%2F..%2Fnumina-artifact-probe-secret.txt",
            "/numina-artifact-probe-secret.txt",
        ]:
            response = client.get(
                f"/api/v1/ai/sessions/{session.id}/artifacts/{candidate}",
                headers=auth_headers,
            )
            assert response.status_code == 404
            assert "SHOULD_NOT_LEAK" not in response.text
    finally:
        outside_secret.unlink(missing_ok=True)
