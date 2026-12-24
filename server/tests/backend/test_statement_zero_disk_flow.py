"""End-to-end zero-disk flow through collect_and_stage (offline fixtures)."""

from datetime import UTC, datetime
from unittest.mock import patch

from apps.backend.app.constants.statement_tags import CURRENT_CONSENT_VERSION
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.statement_import import (
    StatementImportPreference,
    StatementIsolationReview,
)
from apps.backend.app.services.statement_fixtures import (
    golden_balanced_statement,
    golden_pdf_statement,
    golden_scanned_pdf_statement,
    golden_unbalanced_statement,
)
from apps.backend.app.services.statement_import import collect_and_stage
from packages.db.models.statement_hash_ledger import StatementHashLedger
from packages.domain.consent.agreement import (
    CURRENT_AGREEMENT_VERSION,
    current_agreement_hash,
)
from packages.domain.consent.service import grant_lease

FAMILY_ID = 9_200_001
USER_ID = 9_200_002


def _enable(db):
    db.add(
        StatementImportPreference(
            family_id=FAMILY_ID,
            enabled=True,
            consent_version=CURRENT_CONSENT_VERSION,
            consented_at=datetime.now(UTC),
            consented_by=USER_ID,
            revoked_at=None,
        )
    )
    db.flush()
    grant_lease(
        db,
        family_id=FAMILY_ID,
        user_id=USER_ID,
        agreement_version=CURRENT_AGREEMENT_VERSION,
        agreement_text_hash=current_agreement_hash(),
        scope={"mailbox_source": ["gmail"], "data_categories": ["statements"]},
        read_only_oauth_token="fixture-readonly-token",
    )
    db.flush()


def _ledger(db):
    return (
        db.query(StatementHashLedger)
        .filter(StatementHashLedger.family_id == FAMILY_ID)
        .all()
    )


def _drafts(db):
    return db.query(DraftImport).filter(DraftImport.family_id == FAMILY_ID).all()


def test_balanced_attachment_stages_draft_and_records_minimal_ledger(
    db, tmp_path, monkeypatch
):
    from apps.backend.app.config import settings as backend_settings

    monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
    _enable(db)

    result = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert result["staged"] is True
    rows = _ledger(db)
    assert len(rows) == 1
    row = rows[0]
    assert row.source_filename == "cmb-credit-card-2026-11.pdf"
    assert len(row.file_hash_sha256) == 64
    assert row.mime == "text/csv"
    assert row.imap_uidvalidity == 1
    assert row.imap_uid == 1001
    assert row.consent_version == CURRENT_CONSENT_VERSION
    assert len(_drafts(db)) == 1
    assert not any(p.is_file() for p in tmp_path.rglob("*"))


def test_same_attachment_twice_is_deduped_at_ledger(db):
    _enable(db)

    first = collect_and_stage(db, FAMILY_ID, USER_ID)
    second = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert first["staged"] is True
    assert second == {"staged": False, "reason": "duplicate"}
    assert len(_ledger(db)) == 1
    assert len(_drafts(db)) == 1


def test_unbalanced_attachment_goes_to_isolation_and_records_ledger(db):
    _enable(db)

    with patch(
        "apps.backend.app.services.statement_import.collect_statement",
        return_value=golden_unbalanced_statement(),
    ):
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert result["staged"] is False
    assert result["isolation_review_id"] is not None
    assert (
        db.query(StatementIsolationReview).filter_by(family_id=FAMILY_ID).count() == 1
    )
    assert _drafts(db) == []
    assert len(_ledger(db)) == 1


def test_parse_failure_records_no_ledger_and_no_draft(db):
    _enable(db)
    broken = golden_balanced_statement()
    broken["attachment_bytes"] = b"%PDF-1.4 not a table statement" + b"\x00" * 40
    broken["attachment_mime"] = "application/pdf"

    with patch(
        "apps.backend.app.services.statement_import.collect_statement",
        return_value=broken,
    ):
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert result == {"staged": False, "reason": "parse_failed"}
    assert _ledger(db) == []
    assert _drafts(db) == []


def test_validation_failure_records_no_ledger(db):
    _enable(db)
    bad = golden_balanced_statement()
    bad["attachment_bytes"] = b"garbage-bytes-not-a-statement"
    bad["attachment_mime"] = "text/csv"

    with patch(
        "apps.backend.app.services.statement_import.collect_statement",
        return_value=bad,
    ):
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert result == {"staged": False, "reason": "invalid_attachment"}
    assert _ledger(db) == []
    assert _drafts(db) == []


def test_ae1_password_free_pdf_parses_in_memory_without_files(
    db, tmp_path, monkeypatch
):
    """AE1: a password-free PDF statement parses in memory; no file is created."""
    from apps.backend.app.config import settings as backend_settings

    monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
    _enable(db)

    with patch(
        "apps.backend.app.services.statement_import.collect_statement",
        return_value=golden_pdf_statement(),
    ):
        result = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert result["staged"] is True
    rows = _ledger(db)
    assert len(rows) == 1
    assert rows[0].mime == "application/pdf"
    assert len(_drafts(db)) == 1
    assert not any(p.is_file() for p in tmp_path.rglob("*"))


def test_revoked_lease_mid_run_stops_processing(db, monkeypatch):
    from packages.db.models.consent_lease import ConsentLease
    from packages.domain.consent.service import revoke_lease

    _enable(db)

    def _collect_and_revoke():
        lease = db.query(ConsentLease).filter_by(family_id=FAMILY_ID).one()
        revoke_lease(db, lease.id)
        return golden_balanced_statement()

    monkeypatch.setattr(
        "apps.backend.app.services.statement_import.collect_statement",
        _collect_and_revoke,
    )

    result = collect_and_stage(db, FAMILY_ID, USER_ID)

    assert result == {"staged": False, "reason": "gate_denied:revoked_mid_run"}
    assert _ledger(db) == []
    assert _drafts(db) == []


def test_scanned_pdf_end_to_end_via_agent_inline_ocr(db, tmp_path, monkeypatch):
    """Arm (a) email path: scanned PDF -> in-memory render -> base64 ->
    agent images_b64 inline OCR -> StatementData -> staged + ledger."""
    from apps.backend.app.config import settings as backend_settings

    monkeypatch.setattr(backend_settings, "DATA_ROOT", str(tmp_path))
    _enable(db)
    captured: dict = {}

    class _FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "transactions": [
                    {
                        "date": "2026-11-03",
                        "amount": "-58.40",
                        "counterparty": "Starbucks",
                    },
                    {
                        "date": "2026-11-12",
                        "amount": "-70.00",
                        "counterparty": "Meituan",
                    },
                ]
            }

    class _FakeAgentClient:
        async def post(self, endpoint, json=None, **kwargs):
            captured["endpoint"] = endpoint
            captured["payload"] = json
            captured["page_count"] = len(json["images_b64"])
            return _FakeResponse()

    with patch(
        "apps.backend.app.services.statement_import.collect_statement",
        return_value=golden_scanned_pdf_statement(),
    ):
        result = collect_and_stage(
            db, FAMILY_ID, USER_ID, agent_client=_FakeAgentClient()
        )

    assert result["staged"] is True
    assert captured["endpoint"] == "/import/parse"
    assert captured["payload"]["text"] == ""
    assert captured["page_count"] >= 1
    rows = _ledger(db)
    assert len(rows) == 1
    assert rows[0].mime == "application/pdf"
    assert len(_drafts(db)) == 1
    assert not any(p.is_file() for p in tmp_path.rglob("*"))
