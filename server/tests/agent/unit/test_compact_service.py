"""Regression tests for ``apps.agent.services.compact_service.compact_thread``.

``compact_thread_context`` expects a ``CheckpointStateAccessor``: its ``aget``
must return a materialized ``StateSnapshot`` (``.config`` / ``.values``). Passing
the shared LangGraph saver directly hits ``BaseCheckpointSaver.aget``, which
returns the raw checkpoint ``dict``, raising ``AttributeError: 'dict' object has
no attribute 'config'`` (observed in agent-app.log, 2026-12-11).
"""

from types import SimpleNamespace
from unittest.mock import patch

from deerflow.runtime.checkpoint_state import (
    CheckpointStateAccessor,
    build_state_mutation_graph,
)
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver

from apps.agent.services import compact_service


class _FakeCompactionMiddleware:
    """Deterministic stand-in for DeerFlow's summarization middleware (no LLM)."""

    def __init__(self) -> None:
        self.prepare_calls = 0

    def _prepare_compaction(self, state, *, force=False):
        self.prepare_calls += 1
        return (state["messages"][:-1], state["messages"][-1:], state.get("summary_text"), 42)

    async def acompact_state(self, state, runtime, *, force=False, raise_on_failure=False):
        messages_to_summarize, preserved_messages, _previous, total_tokens = self._prepare_compaction(
            state, force=force
        )
        return SimpleNamespace(
            summary_text="COMPRESSED SUMMARY",
            messages_to_summarize=tuple(messages_to_summarize),
            preserved_messages=tuple(preserved_messages),
            total_tokens=total_tokens,
        )


async def _seed_thread(saver: InMemorySaver, thread_id: str) -> CheckpointStateAccessor:
    """Write a head checkpoint through the same state-only mutation graph shape."""
    graph = build_state_mutation_graph("seed", "full")
    accessor = CheckpointStateAccessor.bind(graph, saver, mode="full")
    await accessor.aupdate(
        {"configurable": {"thread_id": thread_id, "checkpoint_ns": ""}},
        {
            "messages": [
                HumanMessage(id="h1", content="old question"),
                AIMessage(id="a1", content="old answer"),
                HumanMessage(id="h2", content="latest question"),
            ]
        },
        as_node="seed",
    )
    return accessor


async def test_compact_thread_works_with_shared_checkpointer():
    """The shared saver is bound into a mutation accessor; compaction sticks."""
    saver = InMemorySaver()
    seed_accessor = await _seed_thread(saver, "thread-compact-1")
    middleware = _FakeCompactionMiddleware()

    with (
        patch.object(compact_service, "frozen_checkpoint_channel_mode", return_value="full"),
        patch(
            "deerflow.runtime.context_compaction._create_compaction_middleware",
            return_value=middleware,
        ),
        patch(
            "deerflow.runtime.context_compaction.get_app_config",
            return_value=SimpleNamespace(),
        ),
    ):
        result = await compact_service.compact_thread(
            saver, "thread-compact-1", user_id="u1"
        )

    assert result.compacted is True
    assert result.removed_message_count == 2
    assert result.preserved_message_count == 1
    assert result.summary_updated is True
    assert result.checkpoint_id
    assert middleware.prepare_calls == 1

    snapshot = await seed_accessor.aget(
        {"configurable": {"thread_id": "thread-compact-1", "checkpoint_ns": ""}}
    )
    assert [message.id for message in snapshot.values["messages"]] == ["h2"]
    assert snapshot.values["summary_text"] == "COMPRESSED SUMMARY"
    assert snapshot.next == ()
