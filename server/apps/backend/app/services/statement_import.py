"""Statement import orchestration.

Order matters: consent gate -> collect -> balance gate -> stage. A statement
that does not reconcile never becomes a pending draft, because a pending
draft is the thing the user is asked to confirm.

Nothing here writes the statement body anywhere. The collected statement is
an in-memory structure; only its filename and hash are persisted, and the
temporary path (when a future collector provides one) is destroyed.
"""

import json
import uuid
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path

from sqlalchemy.orm import Session

from apps.backend.app.constants.statement_tags import (
    CURRENT_CONSENT_VERSION,
    validate_cost_tags,
)
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.statement_import import (
    StatementImportPreference,
    StatementIsolationReview,
)
from apps.backend.app.models.statement_transaction import StatementTransaction
from apps.backend.app.services.statement_fingerprint import (
    compute_fingerprint,
    normalize_amount,
    normalize_bank,
    normalize_posting_date,
)
from packages.core.logging import get_logger

logger = get_logger(__name__)

TARGET_MODEL = "statement_transaction"
SOURCE_FORMAT = "statement"

_CENT = Decimal("0.01")


# ---------------------------------------------------------------------------
# Consent gate
# ---------------------------------------------------------------------------


def get_preference(db: Session, family_id: int) -> StatementImportPreference | None:
    return (
        db.query(StatementImportPreference)
        .filter(StatementImportPreference.family_id == family_id)
        .first()
    )


def is_active(preference: StatementImportPreference | None) -> bool:
    """True only for an enabled, consented, unrevoked, current-version row."""
    if preference is None:
        return False
    return bool(
        preference.enabled
        and preference.consented_at is not None
        and preference.consented_by is not None
        and preference.revoked_at is None
        and preference.consent_version == CURRENT_CONSENT_VERSION
    )


# ---------------------------------------------------------------------------
# Balance gate
# ---------------------------------------------------------------------------


def _to_finite_decimal(value: object) -> Decimal | None:
    """Parse a money value, or return None when it is malformed or non-finite."""
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return amount if amount.is_finite() else None


def validate_balance(
    opening_balance: Decimal | str,
    transactions: list[dict],
    closing_balance: Decimal | str,
) -> tuple[bool, Decimal | None, Decimal | None]:
    """Check ``opening + sum(amounts) == closing`` exactly.

    Returns ``(balanced, computed, deviation)``. Amounts are signed, so the
    sum of the rows is the net movement and no separate income/expense split
    is needed. Malformed or non-finite input is not reconcilable: it returns
    ``(False, None, None)`` so the statement goes to isolation instead of
    crashing the caller.
    """
    opening = _to_finite_decimal(opening_balance)
    closing = _to_finite_decimal(closing_balance)
    if opening is None or closing is None:
        return False, None, None
    amounts: list[Decimal] = []
    for tx in transactions:
        if not isinstance(tx, dict) or "amount" not in tx:
            return False, None, None
        amount = _to_finite_decimal(tx["amount"])
        if amount is None:
            return False, None, None
        amounts.append(amount)
    total = sum(amounts, Decimal("0"))
    computed = (opening + total).quantize(_CENT, rounding=ROUND_HALF_UP)
    deviation = (computed - closing).quantize(_CENT, rounding=ROUND_HALF_UP)
    return deviation == Decimal("0.00"), computed, deviation


# ---------------------------------------------------------------------------
# Collection
# ---------------------------------------------------------------------------


def collect_statement(family_id: int | None = None) -> dict:
    """Wave A collection: a golden fixture, never a mailbox.

    Real IMAP collection lives in a separate workspace. The return shape is
    what a real collector would produce.
    """
    from apps.backend.app.services.statement_fixtures import (
        golden_balanced_statement,
    )

    return golden_balanced_statement()


def _destroy_statement_file(path: str | Path | None) -> None:
    """Remove a temporary statement file, if a collector produced one."""
    if not path:
        return
    try:
        Path(path).unlink(missing_ok=True)
    except OSError:
        logger.warning("statement temp file could not be removed: %s", path)


# ---------------------------------------------------------------------------
# Candidate building
# ---------------------------------------------------------------------------


def _build_candidate(transaction: dict) -> dict:
    """One preview candidate, with the amount kept exact as a string."""
    return {
        "target_model": TARGET_MODEL,
        "temp_id": f"tmp_{uuid.uuid4().hex[:8]}",
        "name": str(transaction["counterparty"]),
        "bank": str(transaction.get("bank") or ""),
        "posting_date": normalize_posting_date(transaction["posting_date"]).isoformat(),
        "amount": normalize_amount(transaction["amount"]),
        "counterparty": str(transaction["counterparty"]),
        "currency": str(transaction.get("currency") or "CNY"),
        "cost_tag": validate_cost_tags(transaction.get("cost_tag")),
        "notes": transaction.get("notes"),
        "is_duplicate": False,
    }


def _mark_duplicates(db: Session, family_id: int, items: list[dict]) -> None:
    """Flag candidates whose fingerprint already exists for this family."""
    fingerprints: dict[str, str] = {}
    for item in items:
        item["fingerprint"] = compute_fingerprint(
            item["bank"],
            item["posting_date"],
            item["amount"],
            item["counterparty"],
        )
        fingerprints[item["fingerprint"]] = item["fingerprint"]
    if not fingerprints:
        return
    existing = {
        row[0]
        for row in db.query(StatementTransaction.fingerprint)
        .filter(
            StatementTransaction.family_id == family_id,
            StatementTransaction.fingerprint.in_(list(fingerprints)),
        )
        .all()
    }
    for item in items:
        item["is_duplicate"] = item["fingerprint"] in existing


def _minimize_transaction_for_model(transaction: dict) -> dict:
    """Only the fields a classifier needs — nothing that identifies a person.

    Account numbers, statement filenames, full notes, and message metadata
    stay out.
    """
    return {
        "bank": transaction.get("bank"),
        "posting_date": transaction.get("posting_date"),
        "amount": transaction.get("amount"),
        "counterparty": transaction.get("counterparty"),
        "currency": transaction.get("currency"),
        "cost_tag_hint": validate_cost_tags(transaction.get("cost_tag")),
    }


# ---------------------------------------------------------------------------
# Staging
# ---------------------------------------------------------------------------


def _isolation_diagnostic(
    opening: Decimal | None,
    closing: Decimal | None,
    computed: Decimal | None,
    deviation: Decimal | None,
) -> str:
    """Non-identifying balance deltas only — never statement rows."""
    return json.dumps(
        {
            "opening_balance": str(opening) if opening is not None else None,
            "closing_balance": str(closing) if closing is not None else None,
            "computed_balance": str(computed) if computed is not None else None,
            "deviation": str(deviation) if deviation is not None else None,
        },
        ensure_ascii=False,
    )


def _stage_isolation_review(
    db: Session,
    family_id: int,
    statement: dict,
    opening: object,
    closing: object,
    computed: Decimal | None,
    deviation: Decimal | None,
    reason: str = "unbalanced",
) -> dict:
    """Write a non-identifying isolation review and return the stage result."""
    opening_dec = _to_finite_decimal(opening) if opening is not None else None
    closing_dec = _to_finite_decimal(closing) if closing is not None else None
    bank = str(statement.get("bank") or "")
    statement_date = statement.get("statement_date")
    try:
        statement_date_value = (
            normalize_posting_date(statement_date) if statement_date else None
        )
    except ValueError:
        statement_date_value = None
    try:
        bank_value = normalize_bank(bank) if bank else None
    except ValueError:
        bank_value = None
    review = StatementIsolationReview(
        family_id=family_id,
        source_filename=str(statement["source_filename"]),
        file_hash=str(statement["file_hash"]),
        bank=bank_value,
        statement_date=statement_date_value,
        opening_balance=opening_dec,
        closing_balance=closing_dec,
        computed_balance=computed,
        diagnostic=_isolation_diagnostic(opening_dec, closing_dec, computed, deviation),
        status="open",
    )
    db.add(review)
    db.flush()
    logger.info(
        "statement held for review family=%s reason=%s deviation=%s",
        family_id,
        reason,
        deviation,
    )
    return {
        "staged": False,
        "reason": reason,
        "isolation_review_id": str(review.id),
        "deviation": str(deviation) if deviation is not None else None,
    }


def stage_statement(
    db: Session,
    family_id: int,
    user_id: int,
    statement: dict,
) -> dict:
    """Balance-gate a statement and stage it.

    Balanced -> one ``pending`` draft holding the transaction candidates.
    Unbalanced -> one isolation review, and no pending draft at all.
    """
    opening = statement.get("opening_balance")
    closing = statement.get("closing_balance")
    transactions = statement.get("transactions") or []
    # A statement without both balances cannot be reconciled, so it cannot
    # become a pending draft either.
    if opening is not None and closing is not None:
        balanced, computed, deviation = validate_balance(opening, transactions, closing)
    else:
        balanced, computed, deviation = False, None, None

    bank = str(statement.get("bank") or "")

    if not balanced:
        return _stage_isolation_review(
            db,
            family_id,
            statement,
            opening,
            closing,
            computed,
            deviation,
        )

    items = []
    try:
        for transaction in transactions:
            enriched = dict(transaction)
            enriched["bank"] = bank
            items.append(_build_candidate(enriched))
    except (KeyError, TypeError, ValueError):
        # A row we cannot normalize cannot be confirmed; hold the statement
        # for review rather than failing the whole run.
        return _stage_isolation_review(
            db,
            family_id,
            statement,
            opening,
            closing,
            computed,
            deviation,
            reason="malformed",
        )
    _mark_duplicates(db, family_id, items)

    draft = DraftImport(
        family_id=family_id,
        user_id=user_id,
        source_filename=str(statement["source_filename"]),
        source_format=SOURCE_FORMAT,
        file_hash=str(statement["file_hash"]),
        status="pending",
    )
    draft.set_parsed_items(items)
    db.add(draft)
    db.flush()

    logger.info(
        "statement staged family=%s draft=%s candidates=%s",
        family_id,
        draft.id,
        len(items),
    )
    return {
        "staged": True,
        "reason": "balanced",
        "draft_id": str(draft.id),
        "item_count": len(items),
    }


def _already_staged(db: Session, family_id: int, file_hash: object) -> bool:
    """True when this family already has a draft for the same statement file."""
    if not file_hash:
        return False
    return (
        db.query(DraftImport.id)
        .filter(
            DraftImport.family_id == family_id,
            DraftImport.file_hash == str(file_hash),
        )
        .first()
        is not None
    )


def collect_and_stage(db: Session, family_id: int, user_id: int) -> dict:
    """Scheduler entry point: gate, collect, stage, destroy."""
    preference = get_preference(db, family_id)
    if not is_active(preference):
        return {"staged": False, "reason": "not_enabled"}

    statement = collect_statement(family_id)
    try:
        if _already_staged(db, family_id, statement.get("file_hash")):
            return {"staged": False, "reason": "already_staged"}
        return stage_statement(db, family_id, user_id, statement)
    finally:
        _destroy_statement_file(statement.get("local_path"))


def build_model_payload(transaction: dict) -> dict:
    """Public wrapper used by the classification path."""
    return _minimize_transaction_for_model(transaction)


__all__ = [
    "TARGET_MODEL",
    "SOURCE_FORMAT",
    "collect_and_stage",
    "collect_statement",
    "build_model_payload",
    "get_preference",
    "is_active",
    "stage_statement",
    "validate_balance",
]
