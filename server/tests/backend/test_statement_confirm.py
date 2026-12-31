"""Statement transaction confirm and rollback behaviour."""

from decimal import Decimal

from apps.backend.app.constants.statement_tags import (
    COST_TAG_SURVIVAL,
    COST_TAG_WASTE,
)
from apps.backend.app.models.asset import Asset
from apps.backend.app.models.category import Category
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.statement_transaction import StatementTransaction

CONFIRM = "/api/v1/import/confirm"
ROLLBACK = "/api/v1/import/rollback"


def _body(resp):
    body = resp.json()
    return body.get("data") if body.get("data") is not None else body


def _me(client, headers):
    return _body(client.get("/api/v1/auth/me", headers=headers))


def _item(**overrides):
    values = {
        "temp_id": "tmp_stmt_1",
        "name": "星巴克咖啡",
        "target_model": "statement_transaction",
        "bank": "招商银行",
        "posting_date": "2026-11-03",
        "amount": "-58.40",
        "counterparty": "星巴克咖啡",
        "currency": "CNY",
    }
    values.update(overrides)
    return values


def _confirm(client, headers, items, draft_id=None):
    payload = {"items": items}
    if draft_id is not None:
        payload["draft_id"] = str(draft_id)
    return client.post(CONFIRM, headers=headers, json=payload)


def _rows(db, family_id):
    return (
        db.query(StatementTransaction)
        .filter(StatementTransaction.family_id == family_id)
        .all()
    )


class TestConfirmStatementTransaction:
    def test_creates_one_ledger_row(self, client, auth_headers, db):
        me = _me(client, auth_headers)

        resp = _confirm(client, auth_headers, [_item()])

        assert resp.status_code == 200
        data = _body(resp)
        assert data["created"] == 1
        assert data["items"][0]["status"] == "created"
        rows = _rows(db, me["family_id"])
        assert len(rows) == 1
        assert rows[0].amount == Decimal("-58.40")
        assert len(rows[0].fingerprint) == 64

    def test_repeat_import_is_duplicate_not_a_second_row(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)
        _confirm(client, auth_headers, [_item()])

        resp = _confirm(client, auth_headers, [_item(temp_id="tmp_stmt_2")])

        data = _body(resp)
        assert data["created"] == 0
        assert data["items"][0]["status"] == "duplicate"
        assert len(_rows(db, me["family_id"])) == 1

    def test_duplicate_within_one_batch_does_not_abort_the_batch(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)

        resp = _confirm(
            client,
            auth_headers,
            [
                _item(temp_id="tmp_a"),
                _item(temp_id="tmp_b"),
                _item(
                    temp_id="tmp_c",
                    counterparty="美团外卖",
                    name="美团外卖",
                    amount="-70.00",
                    posting_date="2026-11-12",
                ),
            ],
        )

        statuses = [i["status"] for i in _body(resp)["items"]]
        assert statuses == ["created", "duplicate", "created"]
        assert len(_rows(db, me["family_id"])) == 2

    def test_dedup_is_family_scoped(
        self, client, auth_headers, second_user_headers, db
    ):
        me = _me(client, auth_headers)
        other = _me(client, second_user_headers)

        _confirm(client, auth_headers, [_item()])
        resp = _confirm(client, second_user_headers, [_item()])

        assert _body(resp)["items"][0]["status"] == "created"
        assert len(_rows(db, me["family_id"])) == 1
        assert len(_rows(db, other["family_id"])) == 1

    def test_confirm_records_ids_and_commits_draft(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        draft = DraftImport(
            family_id=me["family_id"],
            user_id=me["id"],
            source_filename="stmt.pdf",
            source_format="statement",
            status="pending",
        )
        db.add(draft)
        db.commit()
        db.refresh(draft)

        resp = _confirm(client, auth_headers, [_item()], draft_id=draft.id)

        assert _body(resp)["created"] == 1
        db.refresh(draft)
        assert draft.status == "committed"
        assert len(draft.get_committed_record_ids()) == 1

    def test_cost_tags_are_stored_verbatim(
        self, client, auth_headers, db, grant_statement_consent
    ):
        me = _me(client, auth_headers)
        grant_statement_consent(me["family_id"], me["id"])

        _confirm(
            client,
            auth_headers,
            [_item(cost_tag=[COST_TAG_WASTE, COST_TAG_SURVIVAL])],
        )

        row = _rows(db, me["family_id"])[0]
        assert row.get_cost_tags() == [COST_TAG_SURVIVAL, COST_TAG_WASTE]

    def test_invalid_amount_reports_error_and_batch_continues(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)

        resp = _confirm(
            client,
            auth_headers,
            [
                _item(temp_id="tmp_bad", amount=None),
                _item(
                    temp_id="tmp_good",
                    counterparty="美团外卖",
                    name="美团外卖",
                    amount="-70.00",
                    posting_date="2026-11-12",
                ),
            ],
        )

        statuses = [i["status"] for i in _body(resp)["items"]]
        assert statuses == ["error", "created"]
        assert len(_rows(db, me["family_id"])) == 1

    def test_missing_counterparty_reports_error(self, client, auth_headers):
        resp = _confirm(client, auth_headers, [_item(counterparty="")])

        assert _body(resp)["items"][0]["status"] == "error"


class TestRollbackStatementTransaction:
    def test_rollback_hard_deletes_the_ledger_row(self, client, auth_headers, db):
        from packages.db.models.statement_hash_ledger import StatementHashLedger

        me = _me(client, auth_headers)
        file_hash = "a" * 64
        draft = DraftImport(
            family_id=me["family_id"],
            user_id=me["id"],
            source_filename="stmt.pdf",
            source_format="statement",
            file_hash=file_hash,
            status="pending",
        )
        db.add(draft)
        db.flush()
        db.add(
            StatementHashLedger(
                family_id=me["family_id"],
                source_filename="stmt.pdf",
                file_hash_sha256=file_hash,
                mime="text/csv",
                imap_uidvalidity=1,
                imap_uid=1001,
                consent_version="v1",
            )
        )
        db.commit()
        db.refresh(draft)
        _confirm(client, auth_headers, [_item()], draft_id=draft.id)

        resp = client.post(f"{ROLLBACK}/{draft.id}", headers=auth_headers)

        assert resp.status_code == 200
        assert _body(resp)["archived_count"] == 1
        assert _rows(db, me["family_id"]) == []
        assert (
            db.query(StatementHashLedger)
            .filter_by(family_id=me["family_id"], file_hash_sha256=file_hash)
            .count()
            == 0
        )

    def test_rolled_back_transaction_can_be_reimported(self, client, auth_headers, db):
        me = _me(client, auth_headers)
        draft = DraftImport(
            family_id=me["family_id"],
            user_id=me["id"],
            source_filename="stmt.pdf",
            source_format="statement",
            status="pending",
        )
        db.add(draft)
        db.commit()
        db.refresh(draft)
        _confirm(client, auth_headers, [_item()], draft_id=draft.id)
        client.post(f"{ROLLBACK}/{draft.id}", headers=auth_headers)

        resp = _confirm(client, auth_headers, [_item(temp_id="tmp_again")])

        assert _body(resp)["items"][0]["status"] == "created"
        assert len(_rows(db, me["family_id"])) == 1

    def test_mixed_draft_archives_asset_and_deletes_transaction(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)
        category = db.query(Category).first()
        assert category is not None
        asset = Asset(
            user_id=me["id"],
            family_id=me["family_id"],
            category_id=category.id,
            name="Imported asset",
            asset_type="financial",
            current_value=Decimal("100.00"),
            status="in_use",
        )
        db.add(asset)
        db.commit()
        db.refresh(asset)

        draft = DraftImport(
            family_id=me["family_id"],
            user_id=me["id"],
            source_filename="stmt.pdf",
            source_format="statement",
            status="pending",
        )
        db.add(draft)
        db.commit()
        db.refresh(draft)
        _confirm(client, auth_headers, [_item()], draft_id=draft.id)

        # Link both record kinds to the one draft.
        db.refresh(draft)
        db.query(DraftImport).filter(DraftImport.id == draft.id).update(
            {
                DraftImport.committed_record_ids: (
                    draft.committed_record_ids.replace("]", f', "{asset.id}"]')
                    if draft.committed_record_ids
                    else f'["{asset.id}"]'
                )
            }
        )
        db.commit()

        resp = client.post(f"{ROLLBACK}/{draft.id}", headers=auth_headers)

        assert resp.status_code == 200
        assert _body(resp)["archived_count"] == 2
        assert _rows(db, me["family_id"]) == []
        db.refresh(asset)
        assert asset.is_archived is True


class TestConfirmRegressions:
    """Regression coverage for confirm-path findings fixed after review."""

    def test_invalid_counterparty_error_is_static_and_does_not_echo_input(
        self, client, auth_headers
    ):
        resp = _confirm(client, auth_headers, [_item(counterparty="   ")])

        item = _body(resp)["items"][0]
        assert item["status"] == "error"
        assert item["error"] == "流水字段无效"

    def test_all_duplicate_draft_commits_with_no_rollback_target(
        self, client, auth_headers, db
    ):
        me = _me(client, auth_headers)
        _confirm(client, auth_headers, [_item()])
        draft = DraftImport(
            family_id=me["family_id"],
            user_id=me["id"],
            source_filename="stmt.pdf",
            source_format="statement",
            status="pending",
        )
        db.add(draft)
        db.commit()
        db.refresh(draft)

        resp = _confirm(client, auth_headers, [_item()], draft_id=draft.id)

        assert _body(resp)["items"][0]["status"] == "duplicate"
        db.refresh(draft)
        assert draft.status == "committed"
        assert draft.get_committed_record_ids() == []

    def test_foreign_family_draft_id_is_not_linked_to_the_row(
        self, client, auth_headers, second_user_headers, db
    ):
        """A draft_id from another family must not become draft_import_id."""
        other = _me(client, second_user_headers)
        foreign_draft = DraftImport(
            family_id=other["family_id"],
            user_id=other["id"],
            source_filename="other.pdf",
            source_format="statement",
            status="pending",
        )
        db.add(foreign_draft)
        db.commit()
        db.refresh(foreign_draft)
        me = _me(client, auth_headers)

        resp = _confirm(client, auth_headers, [_item()], draft_id=foreign_draft.id)

        assert _body(resp)["items"][0]["status"] == "created"
        row = _rows(db, me["family_id"])[0]
        assert row.draft_import_id is None
        db.refresh(foreign_draft)
        assert foreign_draft.status == "pending"
