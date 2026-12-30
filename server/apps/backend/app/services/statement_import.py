"""Statement import orchestration.

Order matters: consent gate -> collect -> balance gate -> stage. A statement
that does not reconcile never becomes a pending draft, because a pending
draft is the thing the user is asked to confirm.

The statement body is never written anywhere: the collected statement is an
in-memory ``Statement``; only its filename and hash are persisted, and a
temporary path (when a future collector provides one) is destroyed.
"""

import hashlib
import json
import uuid
from dataclasses import dataclass, field, replace
from decimal import Decimal, InvalidOperation, Overflow
from enum import StrEnum
from pathlib import Path
from typing import TYPE_CHECKING, Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from apps.backend.app.constants.statement_tags import (
    CURRENT_CONSENT_VERSION,
    extract_cost_tag_labels,
    map_full_to_short,
    normalize_cost_tag_input,
    validate_cost_tags,
)
from apps.backend.app.models.draft_import import DraftImport
from apps.backend.app.models.statement_import import (
    StatementImportPreference,
    StatementIsolationReview,
)
from apps.backend.app.models.statement_transaction import StatementTransaction
from apps.backend.app.services.bank_statement.errors import (
    AdapterExecutionError,
    AdapterRoutingError,
)
from apps.backend.app.services.bank_statement.gate import PrivacyGate
from apps.backend.app.services.bank_statement.router import EmailHeaders
from apps.backend.app.services.statement_fingerprint import (
    compute_fingerprint,
    normalize_amount,
    normalize_bank,
    normalize_counterparty,
    normalize_posting_date,
    parse_decimal,
)
from apps.backend.app.services.statement_zero_disk import (
    AsyncAgentClient,
    Attachment,
    AttachmentValidationError,
    StatementData,
    build_scanned_pdf_handler,
    process_attachment,
)
from apps.backend.app.utils.snowflake import next_id
from packages.core.logging import get_logger
from packages.domain.consent.service import (
    LeaseGateResult,
    evaluate_gate,
    revalidate_gate,
)

if TYPE_CHECKING:
    from apps.backend.app.services.bank_statement.interpreter import ParsedStatement

logger = get_logger(__name__)

TARGET_MODEL = "statement_transaction"
SOURCE_FORMAT = "statement"


class StatementIsolationReason(StrEnum):
    """Reason codes recorded on an isolation review diagnostic."""

    BALANCED = "balanced"
    UNBALANCED = "unbalanced"
    MISSING_BALANCE = "missing_balance"
    TOTALS_MISMATCH = "totals_mismatch"
    FOREIGN_CURRENCY = "foreign_currency"
    MALFORMED = "malformed"


@dataclass(frozen=True)
class BalanceResult:
    """Exact reconciliation outcome — no cent rounding or tolerance."""

    balanced: bool
    computed: Decimal | None
    deviation: Decimal | None
    credit_total: Decimal | None = None
    debit_total: Decimal | None = None
    reason: StatementIsolationReason | str = ""


@dataclass(frozen=True)
class StageOutcome:
    """Typed view over the stage result dict.

    The dict keys (``staged``, ``reason``, ``draft_id``, ``isolation_review_id``,
    ``deviation``, ``item_count``) are the spec's contract; this wrapper lets
    callers decide what was persisted without sniffing ids out of raw strings.
    """

    staged: bool
    reason: str
    draft_id: str | None = None
    isolation_review_id: str | None = None

    @classmethod
    def from_result(cls, result: dict) -> "StageOutcome":
        return cls(
            staged=bool(result.get("staged")),
            reason=str(result.get("reason") or ""),
            draft_id=result.get("draft_id"),
            isolation_review_id=result.get("isolation_review_id"),
        )

    @property
    def has_persisted_row(self) -> bool:
        """True when staging wrote anything that a commit must not discard."""
        return self.staged or self.isolation_review_id is not None


@dataclass(frozen=True)
class Statement:
    """Validated shape of a collected statement."""

    source_filename: str
    file_hash: str
    bank: str
    opening_balance: object
    closing_balance: object
    transactions: list[dict]
    statement_date: object = None
    local_path: str | Path | None = None
    currency: str | None = None
    credit_total: object = None
    debit_total: object = None
    attachment_bytes: bytes | bytearray | None = field(default=None, repr=False)
    attachment_mime: str = "text/csv"
    attachment_uidvalidity: int = 0
    attachment_uid: int = 0
    attachment_from_header: str | None = None
    attachment_subject_header: str | None = None


def _coerce_statement(value: Statement | dict) -> Statement:
    """Accept the typed Statement or a plain collector dict."""
    if isinstance(value, Statement):
        return value
    return Statement(
        source_filename=str(value["source_filename"]),
        file_hash=str(value["file_hash"]),
        bank=str(value.get("bank") or ""),
        opening_balance=value.get("opening_balance"),
        closing_balance=value.get("closing_balance"),
        transactions=list(value.get("transactions") or []),
        statement_date=value.get("statement_date"),
        local_path=value.get("local_path"),
        currency=value.get("currency"),
        credit_total=value.get("credit_total"),
        debit_total=value.get("debit_total"),
        attachment_bytes=value.get("attachment_bytes"),
        attachment_mime=str(value.get("attachment_mime") or "text/csv"),
        attachment_uidvalidity=int(value.get("attachment_uidvalidity") or 0),
        attachment_uid=int(value.get("attachment_uid") or 0),
        attachment_from_header=value.get("attachment_from_header"),
        attachment_subject_header=value.get("attachment_subject_header"),
    )


def statement_from_parsed(
    parsed: "ParsedStatement",
    *,
    source_filename: str,
    file_hash: str,
    bank: str,
    statement_date: object = None,
    currency: str | None = None,
) -> Statement:
    """Map a declarative adapter result into the shape the gate consumes."""
    balance = parsed.balance
    return Statement(
        source_filename=source_filename,
        file_hash=file_hash,
        bank=bank,
        opening_balance=balance.opening_balance if balance else None,
        closing_balance=balance.closing_balance if balance else None,
        transactions=[
            {
                "posting_date": transaction.date,
                "amount": transaction.amount,
                "counterparty": transaction.counterparty,
                "currency": transaction.currency or currency,
            }
            for transaction in parsed.transactions
        ],
        statement_date=statement_date,
        currency=currency,
        credit_total=balance.credit_total if balance else None,
        debit_total=balance.debit_total if balance else None,
    )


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


def _is_missing_balance(value: object) -> bool:
    if value is None:
        return True
    return isinstance(value, str) and not value.strip()


def validate_balance(
    opening_balance: Decimal | str,
    transactions: list[dict],
    closing_balance: Decimal | str,
    *,
    credit_total: object = None,
    debit_total: object = None,
) -> BalanceResult:
    """Check ``opening + credit - debit == closing`` exactly, with no rounding.

    Amounts are signed: credits are positive rows and debits are the absolute
    value of negative rows. When the statement declares its own debit/credit
    totals they must match the row-derived totals, otherwise the statement is
    not reconcilable. Malformed, non-finite, or unrepresentably large input is
    not reconcilable: it returns a failed result with a reason code so the
    statement goes to isolation instead of crashing the caller.
    """
    if _is_missing_balance(opening_balance) or _is_missing_balance(closing_balance):
        return BalanceResult(
            False, None, None, reason=StatementIsolationReason.MISSING_BALANCE
        )
    try:
        opening = parse_decimal(opening_balance)
        closing = parse_decimal(closing_balance)
        declared_credit = None if credit_total is None else parse_decimal(credit_total)
        declared_debit = None if debit_total is None else parse_decimal(debit_total)
        amounts: list[Decimal] = []
        for tx in transactions:
            if not isinstance(tx, dict) or "amount" not in tx:
                return BalanceResult(
                    False, None, None, reason=StatementIsolationReason.MALFORMED
                )
            amounts.append(parse_decimal(tx["amount"]))
    except ValueError:
        return BalanceResult(
            False, None, None, reason=StatementIsolationReason.MALFORMED
        )

    try:
        derived_credit = sum((a for a in amounts if a > 0), Decimal("0"))
        derived_debit = sum((-a for a in amounts if a < 0), Decimal("0"))
        totals_mismatch = (
            declared_credit is not None and declared_credit != derived_credit
        ) or (declared_debit is not None and declared_debit != derived_debit)

        # Align decimal places without rounding (common scale = finest scale
        # present), then compare exactly. This rejects sub-cent imbalances while
        # accepting equal values written with different trailing zeros.
        decimals = [opening, closing, derived_credit, derived_debit]
        scale = max(-int(v.as_tuple().exponent) for v in decimals)
        quantum = Decimal(1).scaleb(-scale)
        opening = opening.quantize(quantum)
        closing = closing.quantize(quantum)
        credit = derived_credit.quantize(quantum)
        debit = derived_debit.quantize(quantum)
        computed = opening + credit - debit
        deviation = computed - closing
    except (InvalidOperation, Overflow):
        # Exponents beyond the decimal context (e.g. ``1e50``) are not
        # reconcilable money; route them to isolation rather than 500.
        return BalanceResult(
            False, None, None, reason=StatementIsolationReason.MALFORMED
        )

    if totals_mismatch:
        return BalanceResult(
            balanced=False,
            computed=computed,
            deviation=deviation,
            credit_total=derived_credit,
            debit_total=derived_debit,
            reason=StatementIsolationReason.TOTALS_MISMATCH,
        )
    balanced = deviation == 0
    reason = (
        StatementIsolationReason.BALANCED
        if balanced
        else StatementIsolationReason.UNBALANCED
    )
    return BalanceResult(
        balanced=balanced,
        computed=computed,
        deviation=deviation,
        credit_total=derived_credit,
        debit_total=derived_debit,
        reason=reason,
    )


def _statement_currency(stmt: Statement, transactions: list[dict]) -> str | None:
    """Settlement currency of the statement.

    Explicit declaration wins; otherwise a single row currency; rows carrying no
    currency at all fall back to CNY. Mixed row currencies with no explicit
    settlement currency return ``None`` because no currency is truthful.
    """
    if stmt.currency and stmt.currency.strip():
        return stmt.currency.strip().upper()
    currencies = {
        str(tx.get("currency")).strip().upper()
        for tx in transactions
        if isinstance(tx, dict) and tx.get("currency")
    }
    if len(currencies) == 1:
        return next(iter(currencies))
    if not currencies:
        return "CNY"
    return None


def _has_foreign_currency(
    transactions: list[dict], statement_currency: str | None
) -> bool:
    for tx in transactions:
        if not isinstance(tx, dict) or not tx.get("currency"):
            continue
        if statement_currency is None:
            return True
        if str(tx["currency"]).strip().upper() != statement_currency:
            return True
    return False


# ---------------------------------------------------------------------------
# Collection
# ---------------------------------------------------------------------------


def collect_statement(
    *,
    mailbox_config: Any = None,
    imap_client: Any = None,
) -> list[Statement]:
    """Collect statements from a read-only IMAP mailbox, or the offline fixture.

    With ``mailbox_config`` (bound to the active consent lease's unwrapped
    OAuth token), attachments are fetched via ``BODY.PEEK`` into memory and
    returned as ``Statement`` objects. Without it, the golden fixture stands in
    for offline verification. No path writes statement bytes to disk.
    """
    from apps.backend.app.services.statement_fixtures import (
        golden_balanced_statement,
    )
    from apps.backend.app.services.statement_imap import (
        MailboxConfig,
        collect_attachments,
        open_imap_client,
    )

    if mailbox_config is None:
        return [_coerce_statement(golden_balanced_statement())]

    config = (
        mailbox_config
        if isinstance(mailbox_config, MailboxConfig)
        else MailboxConfig(**dict(mailbox_config))
    )
    client: Any = imap_client or open_imap_client(config)
    close_client = imap_client is None
    try:
        candidates = collect_attachments(client, config)
    finally:
        if close_client:
            try:
                client.logout()
            except Exception:
                logger.debug("imap logout failed", exc_info=True)

    statements: list[Statement] = []
    for candidate in candidates:
        attachment = candidate.attachment
        statements.append(
            Statement(
                source_filename=attachment.filename,
                file_hash="",
                bank="",
                opening_balance=None,
                closing_balance=None,
                transactions=[],
                attachment_bytes=bytes(attachment.content),
                attachment_mime=attachment.mime,
                attachment_uidvalidity=attachment.uidvalidity,
                attachment_uid=attachment.uid,
                attachment_from_header=attachment.from_header,
                attachment_subject_header=attachment.subject_header,
            )
        )
        attachment.destroy()
    return statements


def _local_path(collected: Statement | dict) -> str | Path | None:
    """Temporary file of a collected statement, whether typed or a plain dict."""
    if isinstance(collected, Statement):
        return collected.local_path
    return collected.get("local_path")


def _destroy_statement_file(path: str | Path | None) -> None:
    """Remove a temporary statement file (R13/R14).

    Not best-effort: if the body cannot be destroyed the run must fail loudly
    rather than leave a statement file on disk.
    """
    if not path:
        return
    Path(path).unlink(missing_ok=True)


def _build_candidate(transaction: dict) -> dict:
    """One preview candidate, with the amount kept exact as a string."""
    cost_tag, cost_tag_scores = normalize_cost_tag_input(
        transaction.get("cost_tag"), transaction.get("cost_tag_scores")
    )
    return {
        "target_model": TARGET_MODEL,
        "temp_id": f"tmp_{uuid.uuid4().hex[:8]}",
        "name": str(transaction["counterparty"]),
        "bank": str(transaction.get("bank") or ""),
        "posting_date": normalize_posting_date(transaction["posting_date"]).isoformat(),
        "amount": normalize_amount(transaction["amount"]),
        "counterparty": str(transaction["counterparty"]),
        "currency": str(transaction.get("currency") or "CNY"),
        "cost_tag": cost_tag,
        "cost_tag_scores": cost_tag_scores,
        "notes": transaction.get("notes"),
        "is_duplicate": False,
    }


def candidate_fingerprint(item: dict) -> str:
    """Compute the family-scoped dedup identity of one preview candidate."""
    return compute_fingerprint(
        item["bank"],
        item["posting_date"],
        item["amount"],
        item["counterparty"],
    )


def _mark_duplicates(db: Session, family_id: int, items: list[dict]) -> None:
    """Flag candidates whose fingerprint already exists for this family."""
    for item in items:
        item["fingerprint"] = candidate_fingerprint(item)
    fingerprints = list({item["fingerprint"] for item in items})
    if not fingerprints:
        return
    existing = {
        row[0]
        for row in db.query(StatementTransaction.fingerprint)
        .filter(
            StatementTransaction.family_id == family_id,
            StatementTransaction.fingerprint.in_(fingerprints),
        )
        .all()
    }
    for item in items:
        item["is_duplicate"] = item["fingerprint"] in existing


def minimize_transaction_for_model(transaction: dict) -> dict:
    """Only the fields a classifier needs — nothing that identifies a person.

    Account numbers, statement filenames, full notes, and message metadata
    stay out. Cost-tag information is projected to the closed short-token
    vocabulary; priority, confidence, and soft scores never enter the payload.

    This is the AE6/R8 boundary helper: the classification cascade that calls
    it lives in an adjacent workspace, so there is no production caller on
    this branch.
    """
    return {
        "bank": transaction.get("bank"),
        "posting_date": transaction.get("posting_date"),
        "amount": transaction.get("amount"),
        "counterparty": transaction.get("counterparty"),
        "currency": transaction.get("currency"),
        "cost_tag_hint": map_full_to_short(
            validate_cost_tags(extract_cost_tag_labels(transaction.get("cost_tag")))
        ),
    }


# ---------------------------------------------------------------------------
# Staging
# ---------------------------------------------------------------------------


def _isolation_diagnostic(
    opening: Decimal | None,
    closing: Decimal | None,
    computed: Decimal | None,
    deviation: Decimal | None,
    *,
    reason: str = "unbalanced",
    currency: str | None = None,
) -> str:
    """Non-identifying balance deltas, reason and currency — never statement rows."""
    return json.dumps(
        {
            "opening_balance": str(opening) if opening is not None else None,
            "closing_balance": str(closing) if closing is not None else None,
            "computed_balance": str(computed) if computed is not None else None,
            "deviation": str(deviation) if deviation is not None else None,
            "reason": reason,
            "currency": currency,
        },
        ensure_ascii=False,
    )


def _safe_decimal(value: object) -> Decimal | None:
    try:
        return parse_decimal(value)
    except ValueError:
        return None


def _stage_isolation_review(
    db: Session,
    family_id: int,
    statement: Statement,
    opening: object,
    closing: object,
    *,
    computed: Decimal | None,
    deviation: Decimal | None,
    reason: StatementIsolationReason | str = StatementIsolationReason.UNBALANCED,
    currency: str | None = None,
) -> dict:
    """Write a non-identifying isolation review and return the stage result."""
    opening_dec = _safe_decimal(opening)
    closing_dec = _safe_decimal(closing)
    try:
        statement_date_value = (
            normalize_posting_date(statement.statement_date)
            if statement.statement_date
            else None
        )
    except ValueError:
        statement_date_value = None
    try:
        bank_value = normalize_bank(statement.bank) if statement.bank else None
    except ValueError:
        bank_value = None
    review = StatementIsolationReview(
        family_id=family_id,
        source_filename=statement.source_filename,
        file_hash=statement.file_hash,
        bank=bank_value,
        statement_date=statement_date_value,
        opening_balance=opening_dec,
        closing_balance=closing_dec,
        computed_balance=computed,
        diagnostic=_isolation_diagnostic(
            opening_dec,
            closing_dec,
            computed,
            deviation,
            reason=reason,
            currency=currency,
        ),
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


def _will_stage_balance(data: StatementData) -> bool:
    """Mirror ``stage_statement``'s balance/currency/candidate decision on ``data``."""
    transactions = list(data.transactions)
    currency = _statement_currency(
        Statement(
            source_filename=data.source_filename,
            file_hash=data.file_hash,
            bank=data.bank,
            opening_balance=data.opening_balance,
            closing_balance=data.closing_balance,
            transactions=transactions,
            statement_date=data.statement_date,
            currency=None,
        ),
        transactions,
    )
    balance = validate_balance(
        data.opening_balance,
        transactions,
        data.closing_balance,
    )
    if not balance.balanced or _has_foreign_currency(transactions, currency):
        return False
    try:
        for transaction in transactions:
            enriched = dict(transaction)
            enriched["bank"] = data.bank
            if not str(enriched.get("currency") or "").strip():
                enriched["currency"] = currency
            _build_candidate(enriched)
    except (KeyError, TypeError, ValueError):
        return False
    return True


def _prepare_classification(
    db: Session,
    family_id: int,
    user_id: int,
    lease_gate: LeaseGateResult,
    *,
    agent_client: AsyncAgentClient | None = None,
):
    """Classify a balanced statement in memory before staging.

    Runs only inside the periodic batch after the opt-in and consent gates,
    immediately before the DB savepoint. Unbalanced statements never reach the
    model; neither do families without a configured provider.
    """
    from apps.backend.app.services.bank_statement.classification import (
        classify_transactions,
    )
    from apps.backend.app.services.bank_statement.model_client import (
        has_configured_llm,
        make_model_caller,
    )

    def _prepare(data: StatementData) -> StatementData:
        transactions = list(data.transactions)
        if not _will_stage_balance(data):
            return data
        if not revalidate_gate(db, lease_gate):
            return data
        preference = get_preference(db, family_id)
        if preference is None or not is_active(preference):
            return data
        if not has_configured_llm(db, family_id):
            return data
        try:
            outcomes = classify_transactions(
                transactions,
                family_id=family_id,
                gate=PrivacyGate(
                    enabled=bool(preference.enabled),
                    consent_granted=bool(preference.consented_at and preference.revoked_at is None),
                ),
                has_configured_llm=True,
                call_model=make_model_caller(family_id, user_id, agent_client=agent_client),
                db=db,
                lease_id=getattr(lease_gate, "lease_id", None),
            )
        except Exception:
            logger.warning(
                "statement classification failed closed family=%s", family_id, exc_info=True
            )
            return data
        for index, (cost_tag, cost_tag_scores) in outcomes.items():
            transactions[index]["cost_tag"] = cost_tag
            transactions[index]["cost_tag_scores"] = cost_tag_scores
        return replace(data, transactions=tuple(transactions))

    return _prepare


def stage_statement(
    db: Session,
    family_id: int,
    user_id: int,
    statement: Statement | dict,
) -> dict:
    """Balance-gate a statement and stage it.

    Balanced -> one ``pending`` draft holding the transaction candidates.
    Unbalanced -> one isolation review, and no pending draft at all.
    """
    stmt = _coerce_statement(statement)
    opening = stmt.opening_balance
    closing = stmt.closing_balance
    transactions = stmt.transactions
    currency = _statement_currency(stmt, transactions)
    balance = validate_balance(
        opening,
        transactions,
        closing,
        credit_total=stmt.credit_total,
        debit_total=stmt.debit_total,
    )
    computed, deviation = balance.computed, balance.deviation
    reason: StatementIsolationReason | str = balance.reason
    if balance.reason in (
        StatementIsolationReason.MISSING_BALANCE,
        StatementIsolationReason.MALFORMED,
    ):
        pass
    elif _has_foreign_currency(transactions, currency):
        reason, computed, deviation = (
            StatementIsolationReason.FOREIGN_CURRENCY,
            None,
            None,
        )
    elif balance.balanced:
        reason = StatementIsolationReason.BALANCED
    if not balance.balanced or reason == StatementIsolationReason.FOREIGN_CURRENCY:
        return _stage_isolation_review(
            db,
            family_id,
            stmt,
            opening,
            closing,
            computed=computed,
            deviation=deviation,
            reason=reason,
            currency=currency,
        )

    items = []
    try:
        for transaction in transactions:
            enriched = dict(transaction)
            enriched["bank"] = stmt.bank
            if not str(enriched.get("currency") or "").strip():
                enriched["currency"] = currency
            items.append(_build_candidate(enriched))
    except (KeyError, TypeError, ValueError):
        # A row we cannot normalize cannot be confirmed; hold the statement
        # for review rather than failing the whole run.
        return _stage_isolation_review(
            db,
            family_id,
            stmt,
            opening,
            closing,
            computed=computed,
            deviation=deviation,
            reason=StatementIsolationReason.MALFORMED,
            currency=currency,
        )
    _mark_duplicates(db, family_id, items)

    draft = DraftImport(
        family_id=family_id,
        user_id=user_id,
        source_filename=stmt.source_filename,
        source_format=SOURCE_FORMAT,
        file_hash=stmt.file_hash,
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


# The consent-lease scope this pipeline requires. Only the stable data
# category is requested; the mailbox source is not hard-coded so any granted
# provider satisfies it.
STATEMENT_PROCESSING_SCOPE: dict[str, list[str]] = {"data_categories": ["statements"]}


def _attachment_from_statement(collected: Statement | dict) -> Attachment | None:
    """Build the in-memory attachment from a collected statement, if present."""
    stmt = _coerce_statement(collected)
    if stmt.attachment_bytes is None:
        return None
    return Attachment(
        filename=stmt.source_filename,
        content=bytearray(stmt.attachment_bytes),
        mime=stmt.attachment_mime,
        uidvalidity=stmt.attachment_uidvalidity,
        uid=stmt.attachment_uid,
        from_header=stmt.attachment_from_header,
        subject_header=stmt.attachment_subject_header,
    )


def _zero_disk_stage_callback(db: Session, family_id: int, user_id: int):
    def _stage(data: StatementData) -> dict:
        return stage_statement(
            db,
            family_id,
            user_id,
            Statement(
                source_filename=data.source_filename,
                file_hash=data.file_hash,
                bank=data.bank,
                opening_balance=data.opening_balance,
                closing_balance=data.closing_balance,
                transactions=list(data.transactions),
                statement_date=data.statement_date,
            ),
        )

    return _stage


def collect_and_stage(
    db: Session,
    family_id: int,
    user_id: int,
    *,
    agent_client: AsyncAgentClient | None = None,
) -> dict:
    """Scheduler entry point: gate, collect, zero-disk process, stage, destroy.

    The email pipeline requires both the product opt-in (preference) and an
    active consent lease whose scope covers statement processing. Image-based
    PDFs are rendered in memory and OCR'd through the agent's inline vision
    endpoint (``agent_client`` is injectable for tests).
    """
    preference = get_preference(db, family_id)
    if preference is None or not is_active(preference):
        return {"staged": False, "reason": "not_enabled"}

    lease_gate = evaluate_gate(db, family_id, STATEMENT_PROCESSING_SCOPE)
    if not lease_gate.allowed or lease_gate.lease_id is None:
        logger.info(
            "statement import denied by consent gate family=%s reason=%s",
            family_id,
            lease_gate.reason,
        )
        return {"staged": False, "reason": f"gate_denied:{lease_gate.reason}"}

    result = _collect_for_lease(db, family_id, lease_gate)
    statements = [
        _coerce_statement(item)
        for item in (result if isinstance(result, list) else [result])
    ]
    try:
        for stmt in statements:
            outcome = _process_collected_statement(
                db, family_id, user_id, stmt, preference, lease_gate, agent_client=agent_client
            )
            if outcome is not None:
                return outcome
        return {"staged": False, "reason": "no_attachments"}
    finally:
        for stmt in statements:
            _destroy_statement_file(_local_path(stmt))


def _collect_for_lease(
    db: Session,
    family_id: int,
    lease_gate: LeaseGateResult,
) -> list[Statement]:
    """Build mailbox config from the active lease, or use the offline fixture."""
    from apps.backend.app.services.statement_imap import MailboxConfig
    from packages.db.models.consent_lease import ConsentLease
    from packages.domain.consent.service import parse_scope, unwrap_lease_token

    lease = db.query(ConsentLease).filter(ConsentLease.id == lease_gate.lease_id).first()
    if lease is None:
        return collect_statement()
    token = unwrap_lease_token(db, lease)
    scope = parse_scope(lease.scope_json)
    sources = scope.get("mailbox_source") or []
    if not sources or not token:
        return collect_statement()

    from apps.backend.app.config import settings

    host = getattr(settings, "STATEMENT_IMAP_HOST", "")
    if not host:
        logger.info("statement import IMAP host not configured family=%s", family_id)
        return collect_statement()
    config = MailboxConfig(
        host=host,
        port=int(getattr(settings, "STATEMENT_IMAP_PORT", 993)),
        username=sources[0],
        oauth_token=token,
        folders=tuple(sources[1:]) or ("INBOX",),
    )
    return collect_statement(mailbox_config=config)


def _process_collected_statement(
    db: Session,
    family_id: int,
    user_id: int,
    stmt: Statement,
    preference: StatementImportPreference,
    lease_gate: LeaseGateResult,
    *,
    agent_client: AsyncAgentClient | None = None,
) -> dict | None:
    """Process one collected statement; return a terminal result or None to continue."""
    attachment = _attachment_from_statement(stmt)
    if attachment is None:
        logger.warning(
            "statement collection returned no attachment bytes family=%s",
            family_id,
        )
        return {"staged": False, "reason": "invalid_attachment"}
    if not revalidate_gate(db, lease_gate):
        logger.info("statement import gate invalidated mid-run family=%s", family_id)
        return {"staged": False, "reason": "gate_denied:revoked_mid_run"}

    privacy_gate = PrivacyGate.enable(consent_granted=True)
    scanned_pdf_handler = build_scanned_pdf_handler(
        family_id=family_id,
        user_id=user_id,
        bank=stmt.bank,
        opening_balance=stmt.opening_balance,
        closing_balance=stmt.closing_balance,
        statement_date=stmt.statement_date,
        agent_client=agent_client,
    )
    try:
        outcome = process_attachment(
            db,
            family_id=family_id,
            consent_version=preference.consent_version or CURRENT_CONSENT_VERSION,
            attachment=attachment,
            gate=privacy_gate,
            stage=_zero_disk_stage_callback(db, family_id, user_id),
            opening_balance=stmt.opening_balance,
            closing_balance=stmt.closing_balance,
            bank=stmt.bank,
            statement_date=stmt.statement_date,
            headers=EmailHeaders(
                from_header=stmt.attachment_from_header,
                subject_header=stmt.attachment_subject_header,
            ),
            scanned_pdf_handler=scanned_pdf_handler,
            prepare=_prepare_classification(
                db,
                family_id,
                user_id,
                lease_gate,
                agent_client=agent_client,
            ),
        )
    except AttachmentValidationError as exc:
        logger.warning("statement attachment rejected family=%s reason=%s", family_id, exc)
        return {"staged": False, "reason": "invalid_attachment"}
    except (AdapterExecutionError, AdapterRoutingError) as exc:
        logger.warning(
            "statement attachment parse failed family=%s reason=%s",
            family_id,
            getattr(exc, "base_message", type(exc).__name__),
        )
        return {"staged": False, "reason": "parse_failed"}
    if outcome.duplicate:
        return {"staged": False, "reason": "duplicate"}
    return outcome.stage_result


def revalidate_isolation_draft(
    db: Session, family_id: int, user_id: int, review: object
) -> dict:
    """Re-parse an isolated statement from its in-memory source and stage if balanced.

    The isolation review holds only filename, hash and balance deltas — never
    statement content. Re-validation therefore uses a consent-gated collection
    and matches the isolated attachment by SHA-256.
    """
    from packages.domain.consent.service import evaluate_gate

    preference = get_preference(db, family_id)
    if preference is None or not is_active(preference):
        return {"revalidated": False, "reason": "not_enabled"}
    lease_gate = evaluate_gate(db, family_id, STATEMENT_PROCESSING_SCOPE)
    if not lease_gate.allowed or lease_gate.lease_id is None:
        return {"revalidated": False, "reason": f"gate_denied:{lease_gate.reason}"}

    collected = _collect_for_lease(db, family_id, lease_gate)
    statements = [
        _coerce_statement(item)
        for item in (collected if isinstance(collected, list) else [collected])
    ]
    target_hash = getattr(review, "file_hash", None)
    gate = PrivacyGate.enable(consent_granted=True)
    for stmt in statements:
        if stmt.attachment_bytes is None:
            continue
        sha = hashlib.sha256(stmt.attachment_bytes).hexdigest()
        if target_hash and sha != target_hash:
            continue
        attachment = Attachment(
            filename=stmt.source_filename,
            content=bytearray(stmt.attachment_bytes),
            mime=stmt.attachment_mime,
            uidvalidity=stmt.attachment_uidvalidity,
            uid=stmt.attachment_uid,
            from_header=stmt.attachment_from_header,
            subject_header=stmt.attachment_subject_header,
        )
        try:
            outcome = process_attachment(
                db,
                family_id=family_id,
                consent_version=preference.consent_version or CURRENT_CONSENT_VERSION,
                attachment=attachment,
                gate=gate,
                stage=_zero_disk_stage_callback(db, family_id, user_id),
                headers=EmailHeaders(
                    from_header=stmt.attachment_from_header,
                    subject_header=stmt.attachment_subject_header,
                ),
            )
        finally:
            attachment.destroy()
        if outcome.stage_result and outcome.stage_result.get("staged"):
            return {"revalidated": True, **outcome.stage_result}
        return {"revalidated": False, "reason": "still_unbalanced"}
    return {"revalidated": False, "reason": "source_unavailable"}


def commit_stage_result(db: Session, result: dict) -> StageOutcome:
    """Commit whatever staging persisted (draft or isolation review).

    A staged draft and an isolation review are both flushed, never committed,
    inside ``collect_and_stage``. The caller that hands the session back to the
    pool must commit or the row is lost; this helper owns that decision so the
    scheduler router does not have to know which stages write what.
    """
    outcome = StageOutcome.from_result(result)
    if outcome.has_persisted_row:
        db.commit()
    return outcome


def insert_statement_transaction(db: Session, values: dict) -> bool:
    """Insert one ledger row in its own savepoint, ignoring a duplicate fingerprint.

    ``UNIQUE(family_id, fingerprint)`` is the dedup source of truth. Each row
    is flushed in a ``db.begin_nested()`` savepoint so an IntegrityError marks
    only that row duplicate and never aborts the rest of the batch (KTD1 / R7).
    """
    row = StatementTransaction(**values)
    savepoint = db.begin_nested()
    try:
        db.add(row)
        db.flush()
    except IntegrityError:
        savepoint.rollback()
        return False
    else:
        savepoint.commit()
    return True


def confirm_statement_items(
    db: Session,
    family_id: int,
    draft_id: int | None,
    items: list[dict],
) -> tuple[list[int], list[dict]]:
    """Persist confirmed statement candidates; duplicates are skipped, not fatal.

    Returns ``(created_row_ids, results)`` where each result is
    ``{"temp_id", "status", "id", "name", "error"}`` in request order and
    every ``id`` is the int row id. Serialization to strings is the job of
    the response boundary (``ConfirmResultItem`` on ``SnowflakeBase`` /
    ``EnvelopeResponse``), never this service.
    """
    created_ids: list[int] = []
    results: list[dict] = []
    # The cost-tag dimension is produced only for families that opted in and
    # hold a current consent; otherwise it writes zero tags (R8, R10, AE7).
    cost_tag_active = is_active(get_preference(db, family_id))
    for item in items:
        temp_id = item.get("temp_id", "")
        name = item.get("name")
        if item.get("amount") is None:
            results.append(
                {"temp_id": temp_id, "status": "error", "error": "流水字段无效"}
            )
            continue
        try:
            fingerprint = candidate_fingerprint(item)
            if cost_tag_active:
                cost_tag, cost_tag_scores = normalize_cost_tag_input(
                    item.get("cost_tag"), item.get("cost_tag_scores")
                )
            else:
                cost_tag, cost_tag_scores = [], None
            values = {
                "id": next_id(),
                "family_id": family_id,
                "draft_import_id": draft_id,
                "bank": normalize_bank(item.get("bank") or ""),
                "posting_date": normalize_posting_date(item.get("posting_date") or ""),
                "amount": Decimal(normalize_amount(item["amount"])),
                "currency": item.get("currency") or "CNY",
                "counterparty": normalize_counterparty(item.get("counterparty") or ""),
                "fingerprint": fingerprint,
                "cost_tag": json.dumps(cost_tag, ensure_ascii=False),
                "cost_tag_scores": (
                    json.dumps(cost_tag_scores, ensure_ascii=False)
                    if cost_tag_scores is not None
                    else None
                ),
            }
        except (KeyError, TypeError, ValueError):
            results.append(
                {"temp_id": temp_id, "status": "error", "error": "流水字段无效"}
            )
            continue

        if not insert_statement_transaction(db, values):
            results.append({"temp_id": temp_id, "status": "duplicate", "name": name})
            continue
        created_ids.append(values["id"])
        results.append(
            {
                "temp_id": temp_id,
                "status": "created",
                "id": values["id"],
                "name": name,
            }
        )
    return created_ids, results


__all__ = [
    "TARGET_MODEL",
    "SOURCE_FORMAT",
    "BalanceResult",
    "StatementIsolationReason",
    "StageOutcome",
    "Statement",
    "candidate_fingerprint",
    "collect_and_stage",
    "commit_stage_result",
    "confirm_statement_items",
    "collect_statement",
    "get_preference",
    "insert_statement_transaction",
    "is_active",
    "minimize_transaction_for_model",
    "stage_statement",
    "statement_from_parsed",
    "validate_balance",
]
