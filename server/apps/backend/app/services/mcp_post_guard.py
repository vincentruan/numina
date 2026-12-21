"""Guard for POSTing MCP messages to a session whose SSE stream has closed.

``SseServerTransport.handle_post_message`` looks the ``session_id`` up in its
``_read_stream_writers`` dict and only returns 404 when the id is *absent*. When
the SSE GET has disconnected the writer stays registered but closed, so the
transport first sends ``202 Accepted`` and then raises ``anyio.ClosedResourceError``
from the closed memory stream — which surfaces as an unhandled exception / 500
with a full traceback in the server log.

Both MCP message endpoints (``/mcp/public/messages`` and
``/internal/mcp/messages``) delegate through :func:`deliver_post_message` so a
dead session gets the same 404 the transport returns for an unknown one.
"""

from __future__ import annotations

import contextlib
from typing import Any
from urllib.parse import parse_qs
from uuid import UUID

import anyio
from starlette.responses import Response

from packages.core.logging import get_logger

logger = get_logger(__name__)

CLOSED_SESSION_BODY = "Could not find session"


def _session_id_from_scope(scope: dict[str, Any]) -> tuple[str | None, UUID | None]:
    """Return the raw ``session_id`` query value and its parsed UUID (if valid)."""
    raw = parse_qs(scope.get("query_string", b"").decode("latin-1")).get(
        "session_id", [None]
    )[0]
    if raw is None:
        return None, None
    with contextlib.suppress(ValueError):
        return raw, UUID(hex=raw)
    return raw, None


def session_writer_is_closed(transport: Any, session_id: UUID | None) -> bool:
    """True when the SSE stream backing *session_id* is gone or closed.

    Mirrors the transport's own lookup so a POST to a dead session gets the
    same 404 it returns for an unknown ``session_id``.
    """
    if session_id is None:
        # Missing/invalid session_id: let the transport return its own 400.
        return False
    writer = transport._read_stream_writers.get(session_id)
    if writer is None:
        return True
    stats = writer.statistics()
    return stats.open_send_streams == 0 or stats.open_receive_streams == 0


async def deliver_post_message(
    transport: Any,
    scope: dict[str, Any],
    receive: Any,
    send: Any,
    *,
    log_prefix: str,
) -> None:
    """Deliver an MCP POST body, answering 404 for sessions that already closed."""
    raw_session_id, session_id = _session_id_from_scope(scope)

    if session_writer_is_closed(transport, session_id):
        logger.warning("%s post to closed session: session_id=%s", log_prefix, raw_session_id)
        response = Response(CLOSED_SESSION_BODY, status_code=404)
        return await response(scope, receive, send)

    try:
        await transport.handle_post_message(scope, receive, send)
    except (anyio.ClosedResourceError, anyio.BrokenResourceError):
        # Session closed between the check above and the delivery attempt; the
        # transport already sent its 202, so just stop the traceback.
        logger.warning(
            "%s session closed during post: session_id=%s", log_prefix, raw_session_id
        )
