"""Read-only IMAP collector and live consent-to-collection tests."""

from __future__ import annotations

from email.message import EmailMessage
from unittest.mock import patch

from apps.backend.app.services.statement_imap import (
    MailboxConfig,
    collect_attachments,
    open_imap_client,
)

CSV_BYTES = (
    b"Transaction Date,Amount,Description\n"
    b"Opening Balance,1000.00,\n"
    b"2026-11-03,-58.40,Starbucks\n"
    b"2026-11-12,-70.00,Meituan\n"
    b"Closing Balance,871.60,\n"
)


class FakeImapClient:
    def __init__(self, raw_message: bytes):
        self.raw_message = raw_message
        self.commands: list[tuple] = []

    def select(self, mailbox: str, readonly: bool = True):
        self.commands.append(("select", mailbox, readonly))
        return "OK", [b"1"]

    def search(self, charset, *criteria):
        self.commands.append(("search", criteria))
        return "OK", [b"1 2"]

    def fetch(self, message_set: str, message_parts: str):
        self.commands.append(("fetch", message_set, message_parts))
        return "OK", [(b"1 (RFC822)", self.raw_message)]

    def logout(self):
        self.commands.append(("logout",))
        return "OK", []


def _message(attachment: bytes) -> bytes:
    msg = EmailMessage()
    msg["From"] = "statements@sample.bank"
    msg["Subject"] = "Monthly Statement"
    msg.set_content("Please find attached your statement.")
    msg.add_attachment(
        attachment,
        maintype="text",
        subtype="csv",
        filename="statement.csv",
    )
    return msg.as_bytes()


def test_collect_attachments_reads_only_and_returns_in_memory_bytes():
    client = FakeImapClient(_message(CSV_BYTES))
    config = MailboxConfig(host="imap.example.com", oauth_token="ya29.readonly", username="user@example.com")

    found = collect_attachments(client, config)

    assert len(found) == 2
    assert found[0].attachment.filename == "statement.csv"
    assert bytes(found[0].attachment.content) == CSV_BYTES
    assert {item.attachment.uid for item in found} == {1, 2}
    assert found[0].attachment.from_header == "statements@sample.bank"
    assert all(cmd[0] != "store" for cmd in client.commands)
    assert ("select", "INBOX", True) in client.commands
    assert ("fetch", "1", "(BODY.PEEK[])") in client.commands


def test_open_imap_client_uses_xoauth2():
    import imaplib

    fake = FakeImapClient(_message(CSV_BYTES))
    auth_calls = []

    def _authenticate(mechanism, callback):
        auth_calls.append((mechanism, callback(b"")))

    fake.authenticate = _authenticate  # type: ignore[attr-defined]
    with patch.object(imaplib, "IMAP4_SSL", return_value=fake):
        client = open_imap_client(
            MailboxConfig(host="imap.example.com", oauth_token="ya29.readonly", username="user@example.com")
        )

    assert client is fake
    assert auth_calls == [("XOAUTH2", b"user=user@example.com\x01auth=Bearer ya29.readonly\x01\x01")]
