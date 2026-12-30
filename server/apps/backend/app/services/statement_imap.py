"""Inbound IMAP collection for consented email statement import.

Reads only RFC 822 headers + attachment bytes from a read-only mailbox via
``imaplib.IMAP4_SSL`` with XOAUTH2. Messages are never marked read (``BODY.PEEK``
and ``readonly=True``; no ``STORE`` command is ever issued), and nothing is
written back to the mailbox or to local disk.

Mailbox credentials come exclusively from the active consent lease's wrapped
OAuth token; this module never reads credentials from settings or disk.
"""

from __future__ import annotations

import contextlib
import email
import imaplib
from dataclasses import dataclass, field
from email.message import Message
from typing import Any, Protocol, cast

from apps.backend.app.services.statement_zero_disk import Attachment
from packages.core.logging import get_logger

logger = get_logger(__name__)

# Conservative limits: keep inbound attachment bytes bounded in memory.
MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
MAX_MESSAGES_PER_POLL = 50
_ALLOWED_MIME = frozenset(
    {
        "application/pdf",
        "text/csv",
        "application/csv",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "application/zip",
        "application/x-zip-compressed",
    }
)
_DEFAULT_FOLDERS = ("INBOX",)


class ImapClient(Protocol):
    """Minimal read-only IMAP surface used by the collector."""

    def select(self, mailbox: str, readonly: bool = True) -> Any: ...

    def search(self, charset: str | None, *criteria: str) -> Any: ...

    def fetch(self, message_set: str, message_parts: str) -> Any: ...

    def logout(self) -> Any: ...


@dataclass(frozen=True)
class MailboxConfig:
    """Where to read statements from, bound to one consent lease."""

    host: str
    oauth_token: str = field(repr=False)
    port: int = 993
    username: str = ""
    folders: tuple[str, ...] = _DEFAULT_FOLDERS
    search_criteria: tuple[str, ...] = ("UNSEEN",)


@dataclass(frozen=True)
class ImapAttachment:
    """One candidate statement attachment with its mailbox coordinates."""

    attachment: Attachment
    message_id: bytes


def _xoauth2(username: str, token: str) -> bytes:
    return f"user={username}\x01auth=Bearer {token}\x01\x01".encode()


def open_imap_client(config: MailboxConfig) -> ImapClient:
    """Open an XOAUTH2-authenticated IMAP4_SSL connection."""
    client: Any = imaplib.IMAP4_SSL(config.host, config.port)
    try:
        client.authenticate("XOAUTH2", lambda _: _xoauth2(config.username, config.oauth_token))
    except Exception:
        with contextlib.suppress(Exception):
            client.logout()
        raise
    return cast("ImapClient", client)


def _decode_filename(part: Message) -> str:
    filename = part.get_filename()
    if not filename:
        return ""
    return filename.replace("\r", "").replace("\n", "")[:255]


def _candidate_parts(message: Message) -> list[tuple[Message, str]]:
    """Return statement attachments with allowed MIME types."""
    parts: list[tuple[Message, str]] = []
    for part in message.walk():
        if part.is_multipart():
            continue
        mime = (part.get_content_type() or "").lower()
        if mime not in _ALLOWED_MIME:
            continue
        filename = _decode_filename(part)
        if not filename:
            continue
        disposition = str(part.get_content_disposition() or "").lower()
        if disposition not in ("attachment", "inline"):
            continue
        parts.append((part, filename))
    return parts


def collect_attachments(
    client: ImapClient,
    config: MailboxConfig,
    *,
    uidvalidity: int = 1,
) -> list[ImapAttachment]:
    """Peek at configured folders and yield in-memory statement attachments.

    Reads at most ``MAX_MESSAGES_PER_POLL`` messages per folder and skips
    attachments larger than ``MAX_ATTACHMENT_BYTES``.
    """
    collected: list[ImapAttachment] = []
    criteria = list(config.search_criteria) or ["ALL"]
    for folder in config.folders:
        status, _ = client.select(folder, readonly=True)
        if status != "OK":
            logger.warning("mailbox folder select failed folder=%s", folder)
            continue
        status, data = client.search(None, *criteria)
        if status != "OK" or not data:
            continue
        uids = data[0].split()[-MAX_MESSAGES_PER_POLL:]
        for uid in uids:
            status, items = client.fetch(
                uid.decode("ascii", errors="ignore"), "(BODY.PEEK[])"
            )
            if status != "OK" or not items:
                continue
            raw = items[0][1] if isinstance(items[0], tuple) else None
            if not isinstance(raw, (bytes, bytearray)):
                continue
            try:
                message = email.message_from_bytes(bytes(raw))
            except Exception:
                logger.warning(
                    "mailbox message parse failed uid=%s",
                    uid.decode("ascii", errors="ignore"),
                )
                continue
            from_header = str(message.get("From") or "")
            subject_header = str(message.get("Subject") or "")
            for part, filename in _candidate_parts(message):
                payload = part.get_payload(decode=True)
                if not isinstance(payload, (bytes, bytearray)) or not payload:
                    continue
                if len(payload) > MAX_ATTACHMENT_BYTES:
                    continue
                collected.append(
                    ImapAttachment(
                        message_id=uid,
                        attachment=Attachment(
                            filename=filename,
                            content=bytearray(payload),
                            mime=part.get_content_type().lower(),
                            uidvalidity=uidvalidity,
                            uid=int(uid),
                            from_header=from_header,
                            subject_header=subject_header,
                        ),
                    )
                )
    return collected
