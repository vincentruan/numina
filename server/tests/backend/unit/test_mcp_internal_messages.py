"""Tests for the internal MCP messages endpoint (agent → backend).

The SSE POST path shares ``mcp_post_guard.deliver_post_message`` with the public
endpoint: posting to a session whose SSE stream already closed must return 404
rather than raise ``anyio.ClosedResourceError`` as an unhandled 500.
"""

from uuid import uuid4

import anyio

from apps.backend.app.routers import mcp_internal
from packages.security.service_auth.agent_jwt import create_agent_token


def _closed_session(session_id):
    """Register a session writer on the shared transport that is already closed."""
    transport = mcp_internal._get_transport()
    send_stream, receive_stream = anyio.create_memory_object_stream(0)
    send_stream.close()
    transport._read_stream_writers[session_id] = send_stream
    return transport, receive_stream


class TestInternalMCPMessagesClosedSession:
    def test_messages_after_session_closed_returns_404(self, client):
        session_id = uuid4()
        transport, receive_stream = _closed_session(session_id)
        try:
            resp = client.post(
                f"/api/v1/internal/mcp/messages?session_id={session_id.hex}",
                headers={"X-Agent-Token": create_agent_token("1834793774176324")},
                json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
            )
        finally:
            transport._read_stream_writers.pop(session_id, None)
            receive_stream.close()

        assert resp.status_code == 404
        assert resp.text == "Could not find session"

    def test_messages_without_session_id_still_returns_400(self, client):
        resp = client.post(
            "/api/v1/internal/mcp/messages",
            headers={"X-Agent-Token": create_agent_token("1834793774176324")},
            json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
        )
        assert resp.status_code == 400
