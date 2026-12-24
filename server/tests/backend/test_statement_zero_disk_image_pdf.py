"""Image-based PDF arm (a): in-memory pixel buffers, no sandbox file."""

from __future__ import annotations

import base64
from pathlib import Path

import pymupdf
import pytest

from apps.backend.app.services.statement_zero_disk import (
    clear_pages,
    encode_pages_base64,
    render_pdf_pages_base64,
    render_pdf_pages_in_memory,
)

JPEG_MAGIC = b"\xff\xd8\xff"


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Bank statement page one")
    data = doc.tobytes()
    doc.close()
    return data


def _files_under(root: Path) -> set[Path]:
    if not root.exists():
        return set()
    return {p for p in root.rglob("*") if p.is_file()}


def test_renders_pages_to_in_memory_jpeg():
    pages = render_pdf_pages_in_memory(_pdf_bytes())

    assert len(pages) == 1
    assert isinstance(pages[0], bytearray)
    assert bytes(pages[0]).startswith(JPEG_MAGIC)
    clear_pages(pages)
    assert len(pages[0]) == 0


def test_render_creates_no_file(tmp_path, monkeypatch):
    from apps.backend.app.config import settings as backend_settings

    monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
    before = _files_under(tmp_path)

    pages = render_pdf_pages_in_memory(_pdf_bytes())

    assert _files_under(tmp_path) == before
    assert len(pages) == 1
    clear_pages(pages)


def test_pages_can_be_base64_encoded_for_inline_agent_payload():
    payload = render_pdf_pages_base64(_pdf_bytes())

    assert len(payload) == 1
    raw = base64.b64decode(payload[0])
    assert raw.startswith(JPEG_MAGIC)


def test_invalid_pdf_returns_no_pages():
    assert render_pdf_pages_in_memory(b"%PDF-1.4 broken") == []


def test_encode_pages_base64_matches_bytes():
    pages = [bytearray(b"one"), bytearray(b"two")]

    encoded = encode_pages_base64(pages)

    assert encoded == [
        base64.b64encode(b"one").decode(),
        base64.b64encode(b"two").decode(),
    ]


@pytest.mark.asyncio
async def test_image_pdf_is_parsed_via_agent_inline_without_disk(tmp_path, monkeypatch):

    from apps.backend.app.config import settings as backend_settings
    from apps.backend.app.services.statement_zero_disk import (
        parse_image_pdf_via_agent,
    )

    monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
    captured: dict = {}

    class _FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"source": "", "report_date": None, "items": []}

    class _FakeClient:
        def __init__(self, family_id, user_id=None, timeout=120.0):
            captured["family_id"] = family_id
            captured["user_id"] = user_id

        async def post(self, path, json=None, **kwargs):
            captured["path"] = path
            captured["payload"] = json
            return _FakeResponse()

    result = await parse_image_pdf_via_agent(
        _pdf_bytes(), "fam-1", user_id="u-1", client=_FakeClient("fam-1")
    )

    assert result == {"source": "", "report_date": None, "items": []}
    assert captured["path"] == "/import/parse"
    assert set(captured["payload"]) == {"text", "images_b64"}
    assert captured["payload"]["text"] == ""
    pages = captured["payload"]["images_b64"]
    assert len(pages) == 1
    assert base64.b64decode(pages[0]).startswith(JPEG_MAGIC)
    assert not any(p.is_file() for p in tmp_path.rglob("*"))
