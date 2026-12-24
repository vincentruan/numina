"""Wave A privacy-minimal lifecycle, proven on golden synthetic fixtures.

No live mailbox, no IMAP, no network. The fixture source stands in for the
(deferred) mailbox reader; the parser is a trivial fixture-only key/value
reader that supplies the already-whitelisted fields.

These tests pin what the product promises: only a filename and a SHA-256 are
kept, attachment bytes are destroyed, nothing lands on local disk, the model
payload carries only whitelisted fields, and the three cost tags are verbatim.
"""

from __future__ import annotations

import ast
import hashlib
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from packages.core.settings import settings
from packages.db.models.consent_lease import (
    COST_TAGS,
    ConsentAuditEvent,
    ConsentLease,
    ConsentStatementRecord,
)
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.audit import append_consent_audit
from packages.domain.consent.service import (
    MINIMAL_MODEL_FIELDS,
    build_minimal_classification_payload,
    evaluate_gate,
    grant_lease,
    record_statement_hash,
    revalidate_gate,
    revoke_lease,
)

FAMILY_ID = 6101
USER_ID = 6102
SCOPE = {"mailbox_source": ["gmail"], "data_categories": ["statements"]}
TOKEN = "fixture-readonly-token"

FIXTURE_DIR = Path(__file__).parent / "fixtures" / "consent"
SERVER_ROOT = Path(__file__).resolve().parents[3]
CONSENT_SOURCES = (
    SERVER_ROOT / "packages" / "domain" / "consent",
    SERVER_ROOT / "apps" / "backend" / "app" / "routers" / "consent.py",
)

_CATEGORY_TO_TAG = {
    "grocery": COST_TAGS[0],
    "investment": COST_TAGS[1],
    "impulse": COST_TAGS[2],
}


@dataclass
class FixtureAttachment:
    """One synthetic statement: bytes plus the parser's minimal fields."""

    filename: str
    content: bytes = b""
    minimal_fields: dict[str, object] = field(default_factory=dict)

    def destroy(self) -> None:
        self.content = b""
        self.minimal_fields = {}


class FixtureAttachmentSource:
    """Read-only stand-in for the mailbox reader; golden files only."""

    def __init__(self, paths: list[Path]) -> None:
        self._paths = paths

    def fetch(self) -> list[FixtureAttachment]:
        return [_parse_fixture(path) for path in self._paths]


def _parse_fixture(path: Path) -> FixtureAttachment:
    raw = path.read_bytes()
    text = raw.decode("utf-8")
    fields: dict[str, object] = {}
    aliases = {"date": "transaction_date"}
    for line in text.splitlines():
        key, _, value = line.partition(":")
        key = key.strip()
        key = aliases.get(key, key)
        if key in (
            "amount",
            "currency",
            "merchant",
            "transaction_date",
            "category_hint",
        ):
            fields[key] = value.strip()
    return FixtureAttachment(filename=path.name, content=raw, minimal_fields=fields)


def _classify(payload: dict[str, object]) -> str:
    """Deterministic stand-in for the deferred classification cascade."""
    hint = str(payload.get("category_hint", ""))
    return _CATEGORY_TO_TAG[hint]


def process_fixture_statements(
    db, lease: ConsentLease, source: FixtureAttachmentSource, *, now=None
):
    """Gate → hash → minimal payload → classify → destroy → record."""
    gate = evaluate_gate(db, lease.family_id, SCOPE, now=now)
    if not gate.allowed:
        return []

    records: list[ConsentStatementRecord] = []
    for attachment in source.fetch():
        try:
            digest = hashlib.sha256(attachment.content).hexdigest()
            payload = build_minimal_classification_payload(
                sha256_hash=digest, **attachment.minimal_fields
            )
            tag = _classify(payload)
            if not revalidate_gate(db, gate, now=now):
                break
            record = record_statement_hash(
                db,
                family_id=lease.family_id,
                lease_id=lease.id,
                source_filename=attachment.filename,
                file_hash_sha256=digest,
                cost_tag=tag,
                destroyed_at=datetime.now(UTC),
            )
            append_consent_audit(
                db,
                family_id=lease.family_id,
                user_id=lease.user_id,
                lease_id=lease.id,
                event_type="consent.statement_processed",
                agreement_version=lease.agreement_version,
                agreement_text_hash=lease.agreement_text_hash,
                scope_json=lease.scope_json,
                expires_at=lease.expires_at,
            )
            records.append(record)
        finally:
            attachment.destroy()
            del attachment

    return records


def _grant(db, **overrides) -> ConsentLease:
    fields = {
        "family_id": FAMILY_ID,
        "user_id": USER_ID,
        "agreement_version": CURRENT_AGREEMENT_VERSION,
        "agreement_text_hash": current_agreement_hash(),
        "scope": SCOPE,
        "read_only_oauth_token": TOKEN,
    }
    fields.update(overrides)
    return grant_lease(db, **fields)


def _snapshot_tree(root: Path) -> set[str]:
    if not root.exists():
        return set()
    return {str(p) for p in root.rglob("*") if p.is_file()}


def test_golden_fixtures_are_synthetic():
    for path in FIXTURE_DIR.iterdir():
        text = path.read_text(encoding="utf-8")
        assert "SYNTHETIC FIXTURE" in text
        assert not re.search(r"\b\d{16}\b", text), "no card-number-shaped data"


def test_records_keep_only_filename_hash_and_tag(packages_db):
    lease = _grant(packages_db)
    source = FixtureAttachmentSource(sorted(FIXTURE_DIR.iterdir()))

    records = process_fixture_statements(packages_db, lease, source)

    assert len(records) == 3
    for record in records:
        assert record.source_filename.endswith(".txt")
        assert len(record.file_hash_sha256) == 64
        assert record.cost_tag in COST_TAGS
        assert record.destroyed_at is not None
        assert not hasattr(record, "content")


class _SharedSource(FixtureAttachmentSource):
    """Returns the same attachment objects so the test can observe destruction."""

    def __init__(self, attachments: list[FixtureAttachment]) -> None:
        self._attachments = attachments

    def fetch(self) -> list[FixtureAttachment]:
        return list(self._attachments)


def test_attachment_bytes_are_destroyed(packages_db):
    lease = _grant(packages_db)
    attachment = _parse_fixture(FIXTURE_DIR / "statement_grocery.txt")
    assert attachment.content

    process_fixture_statements(packages_db, lease, _SharedSource([attachment]))

    assert attachment.content == b""
    assert attachment.minimal_fields == {}


def test_nothing_is_written_to_local_disk(packages_db, tmp_path, monkeypatch):
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(upload_dir))
    before_fixtures = _snapshot_tree(FIXTURE_DIR)
    before_uploads = _snapshot_tree(upload_dir)
    lease = _grant(packages_db)

    process_fixture_statements(
        packages_db, lease, FixtureAttachmentSource(sorted(FIXTURE_DIR.iterdir()))
    )

    assert _snapshot_tree(upload_dir) == before_uploads
    assert _snapshot_tree(FIXTURE_DIR) == before_fixtures


def test_model_payload_carries_only_whitelisted_fields(packages_db):
    attachment = _parse_fixture(FIXTURE_DIR / "statement_investment.txt")
    digest = hashlib.sha256(attachment.content).hexdigest()

    payload = build_minimal_classification_payload(
        sha256_hash=digest, **attachment.minimal_fields
    )

    assert set(payload) <= set(MINIMAL_MODEL_FIELDS)
    assert payload["sha256_hash"] == digest
    rendered = repr(payload)
    for leaked in (
        attachment.filename,
        "statement_investment.txt",
        "SYNTHETIC FIXTURE",
        "Card statement",
    ):
        assert leaked not in rendered


def test_cost_tags_are_verbatim_for_each_fixture(packages_db):
    lease = _grant(packages_db)

    records = process_fixture_statements(
        packages_db, lease, FixtureAttachmentSource(sorted(FIXTURE_DIR.iterdir()))
    )

    tags = sorted(record.cost_tag for record in records)
    assert tags == sorted(COST_TAGS)
    assert COST_TAGS == (
        "生存成本：体面活着的底线",
        "投资成本：未来能变现的种子",
        "浪费成本：为情绪买单",
    )


def test_each_processed_statement_appends_one_audit_event(packages_db):
    lease = _grant(packages_db)

    process_fixture_statements(
        packages_db, lease, FixtureAttachmentSource(sorted(FIXTURE_DIR.iterdir()))
    )

    events = (
        packages_db.query(ConsentAuditEvent)
        .filter_by(lease_id=lease.id, event_type="consent.statement_processed")
        .all()
    )
    assert len(events) == 3
    rendered = repr([event.__dict__ for event in events])
    assert TOKEN not in rendered
    assert "SYNTHETIC FIXTURE" not in rendered


def test_revocation_preserves_history_and_stops_new_rows(packages_db):
    lease = _grant(packages_db)
    source = FixtureAttachmentSource(sorted(FIXTURE_DIR.iterdir()))
    records = process_fixture_statements(packages_db, lease, source)
    hashes = sorted(record.file_hash_sha256 for record in records)

    revoke_lease(packages_db, lease.id)
    packages_db.expire_all()

    again = process_fixture_statements(packages_db, lease, source)
    assert again == []

    stored = (
        packages_db.query(ConsentStatementRecord).filter_by(family_id=FAMILY_ID).all()
    )
    assert sorted(record.file_hash_sha256 for record in stored) == hashes


def test_consent_code_has_no_mailbox_import():
    banned = frozenset(("imaplib", "poplib", "aioimaplib", "imapclient"))
    for source in CONSENT_SOURCES:
        paths = [source] if source.is_file() else list(source.rglob("*.py"))
        for path in paths:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    names = (alias.name.split(".")[0] for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    names = (node.module.split(".")[0],)
                else:
                    continue
                for name in names:
                    assert name not in banned, f"{name} imported in {path}"
