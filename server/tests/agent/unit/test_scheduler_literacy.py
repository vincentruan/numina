"""Test scheduler literacy report job."""

from unittest.mock import AsyncMock, patch

import pytest


@pytest.mark.asyncio
async def test_generate_weekly_literacy_reports_enumerates_families():
    """The scheduler job iterates AI-enabled families and generates reports."""
    from apps.agent.app.scheduler import generate_weekly_literacy_reports

    with patch(
        "apps.agent.app.scheduler.backend_client.get_ai_enabled_families",
        new_callable=AsyncMock,
        return_value=["111", "222"],
    ), patch(
        "apps.agent.app.scheduler.backend_client.get_literacy_children",
        new_callable=AsyncMock,
        return_value=[{"child_id": "333", "display_name": "小宝"}],
    ), patch(
        "apps.agent.app.scheduler.backend_client.generate_literacy_report",
        new_callable=AsyncMock,
    ) as mock_gen, patch(
        "apps.agent.app.scheduler.asyncio.sleep",
        new_callable=AsyncMock,
    ):
        await generate_weekly_literacy_reports()

    assert mock_gen.call_count == 2


@pytest.mark.asyncio
async def test_generate_weekly_literacy_reports_handles_failure():
    """One family failure doesn't abort the entire run."""
    from apps.agent.app.scheduler import generate_weekly_literacy_reports

    call_count = 0

    async def flaky_gen(*args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            raise RuntimeError("simulated failure")

    with patch(
        "apps.agent.app.scheduler.backend_client.get_ai_enabled_families",
        new_callable=AsyncMock,
        return_value=["111", "222"],
    ), patch(
        "apps.agent.app.scheduler.backend_client.get_literacy_children",
        new_callable=AsyncMock,
        return_value=[{"child_id": "333"}],
    ), patch(
        "apps.agent.app.scheduler.backend_client.generate_literacy_report",
        side_effect=flaky_gen,
    ), patch(
        "apps.agent.app.scheduler.asyncio.sleep",
        new_callable=AsyncMock,
    ):
        await generate_weekly_literacy_reports()

    assert call_count == 2


@pytest.mark.asyncio
async def test_generate_weekly_literacy_reports_skips_children_fetch_failure():
    """If fetching children fails for a family, that family is skipped."""
    from apps.agent.app.scheduler import generate_weekly_literacy_reports

    with patch(
        "apps.agent.app.scheduler.backend_client.get_ai_enabled_families",
        new_callable=AsyncMock,
        return_value=["111", "222"],
    ), patch(
        "apps.agent.app.scheduler.backend_client.get_literacy_children",
        new_callable=AsyncMock,
        side_effect=RuntimeError("backend down"),
    ), patch(
        "apps.agent.app.scheduler.backend_client.generate_literacy_report",
        new_callable=AsyncMock,
    ) as mock_gen, patch(
        "apps.agent.app.scheduler.asyncio.sleep",
        new_callable=AsyncMock,
    ):
        await generate_weekly_literacy_reports()

    assert mock_gen.call_count == 0


@pytest.mark.asyncio
async def test_generate_weekly_literacy_reports_skips_empty_child_id():
    """Children without child_id are skipped."""
    from apps.agent.app.scheduler import generate_weekly_literacy_reports

    with patch(
        "apps.agent.app.scheduler.backend_client.get_ai_enabled_families",
        new_callable=AsyncMock,
        return_value=["111"],
    ), patch(
        "apps.agent.app.scheduler.backend_client.get_literacy_children",
        new_callable=AsyncMock,
        return_value=[{"child_id": "", "display_name": "NoID"}],
    ), patch(
        "apps.agent.app.scheduler.backend_client.generate_literacy_report",
        new_callable=AsyncMock,
    ) as mock_gen, patch(
        "apps.agent.app.scheduler.asyncio.sleep",
        new_callable=AsyncMock,
    ):
        await generate_weekly_literacy_reports()

    assert mock_gen.call_count == 0


@pytest.mark.asyncio
async def test_weekly_cron_enumerates_families_through_real_client():
    """The cron enumerates families via the real client (mocked HTTP layer).

    Regression: the job previously hit /internal/ai/enabled-families with an
    agent token for family "0" and no X-Family-Id, failing every Sunday with
    422. The enumeration must use the system token and no family header while
    per-family calls keep their tenant-bound agent headers.
    """
    from unittest.mock import AsyncMock, MagicMock

    from apps.agent.app.scheduler import generate_weekly_literacy_reports

    families_resp = MagicMock()
    families_resp.json.return_value = {"code": "OK", "message": "", "data": ["1001"]}
    families_resp.raise_for_status.return_value = None

    children_resp = MagicMock()
    children_resp.json.return_value = {
        "code": "OK",
        "message": "",
        "data": [{"child_id": "2001", "display_name": "小宝"}],
    }
    children_resp.raise_for_status.return_value = None

    report_resp = MagicMock()
    report_resp.json.return_value = {"code": "OK", "message": "", "data": {"status": "ready"}}
    report_resp.raise_for_status.return_value = None

    calls: list[tuple[str, str, dict]] = []

    def _make_client(method: str, response: MagicMock):
        async def _call(url: str, **kwargs):
            calls.append((method, url, kwargs.get("headers", {})))
            return response

        client = AsyncMock()
        setattr(client, method, AsyncMock(side_effect=_call))
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=False)
        return client

    clients = [
        _make_client("get", families_resp),
        _make_client("get", children_resp),
        _make_client("post", report_resp),
    ]

    with patch(
        "apps.agent.core.backend_client.httpx.AsyncClient", side_effect=clients
    ), patch(
        "apps.agent.app.scheduler.asyncio.sleep",
        new_callable=AsyncMock,
    ):
        await generate_weekly_literacy_reports()

    assert len(calls) == 3
    method, url, headers = calls[0]
    assert method == "get"
    assert url == "/api/v1/internal/ai/enabled-families"
    assert "X-Family-Id" not in headers
    assert headers["Authorization"].startswith("Bearer ")

    # Per-family calls stay tenant-scoped with the enumerated family's ID.
    for _method, _url, family_headers in calls[1:]:
        assert family_headers["X-Family-Id"] == "1001"
