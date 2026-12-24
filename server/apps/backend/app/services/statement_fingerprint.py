"""Transaction fingerprint computation for the statement ledger.

The fingerprint is the cross-batch dedup identity of one transaction:
``sha256(bank, posting_date, amount, counterparty)``. Each of the four
inputs is normalized first, otherwise two spellings of the same
transaction hash differently and dedup silently fails.
"""

import hashlib
import json
import re
import unicodedata
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

_AMOUNT_QUANTUM = Decimal("0.01")

# Punctuation that carries no identity. Removed after NFKC so full-width
# and half-width forms are already unified. Whitespace is deliberately NOT
# here: a space is a word boundary, so "A B" and "AB" stay distinct.
_PUNCTUATION_RE = re.compile(r"[（）()\[\]{}·\-_.，,。;；:：、/\\\"'“”‘’|]+")

# Static alias tables. Wave A does not support family-defined aliases.
_BANK_ALIASES = {
    "招商": "招商银行",
    "cmb": "招商银行",
    "工行": "工商银行",
    "中国工商银行": "工商银行",
    "icbc": "工商银行",
    "建行": "建设银行",
    "中国建设银行": "建设银行",
    "ccb": "建设银行",
    "农行": "农业银行",
    "中国农业银行": "农业银行",
    "abc": "农业银行",
    "中行": "中国银行",
    "中国银行": "中国银行",
    "boc": "中国银行",
    "交行": "交通银行",
    "交通银行": "交通银行",
    "邮储": "邮储银行",
    "中国邮政储蓄银行": "邮储银行",
}

_MERCHANT_ALIASES = {
    "支付宝中国网络技术": "支付宝",
    "财付通": "微信支付",
    "tenpay": "微信支付",
}


def _normalize_text(value: str) -> str:
    """NFKC, casefold, collapse whitespace, then drop punctuation.

    Whitespace is collapsed to a single space *before* punctuation is
    removed, so a space still separates words: "A B" and "AB" stay distinct
    counterparties while "星巴克-咖啡" and "星巴克咖啡" collapse to the same
    form (punctuation carries no identity; whitespace does).
    """
    text = unicodedata.normalize("NFKC", value).casefold()
    text = _PUNCTUATION_RE.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


def normalize_bank(bank: str) -> str:
    normalized = _normalize_text(bank)
    if not normalized:
        raise ValueError("bank must not be empty")
    return _BANK_ALIASES.get(normalized, normalized)


def normalize_counterparty(counterparty: str) -> str:
    normalized = _normalize_text(counterparty)
    if not normalized:
        raise ValueError("counterparty must not be empty")
    return _MERCHANT_ALIASES.get(normalized, normalized)


def normalize_posting_date(value: date | datetime | str) -> date:
    """Parse a posting date into a plain date."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = value.strip()
    for candidate in (text, text.replace("/", "-").replace(".", "-")):
        try:
            return date.fromisoformat(candidate)
        except ValueError:
            continue
    raise ValueError(f"unparseable posting_date: {value!r}")


def parse_decimal(value: object) -> Decimal:
    """Parse a finite Decimal from a money value, or raise ValueError."""
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("amount must be a finite decimal") from exc
    if not amount.is_finite():
        raise ValueError("amount must be a finite decimal")
    return amount


def normalize_amount(value: Decimal | int | float | str) -> str:
    """Exact decimal string, quantized to cents.

    Floats are routed through ``str`` so the binary representation never
    reaches the hash.
    """
    return format(
        parse_decimal(value).quantize(_AMOUNT_QUANTUM, rounding=ROUND_HALF_UP), "f"
    )


def compute_fingerprint(
    bank: str,
    posting_date: date | datetime | str,
    amount: Decimal | int | float | str,
    counterparty: str,
) -> str:
    """Stable SHA-256 identity for one transaction within a family.

    Accepts raw (possibly un-normalized) identity fields and normalizes each
    one first, so callers never need to pre-normalize.
    """
    payload = [
        normalize_bank(bank),
        normalize_posting_date(posting_date).isoformat(),
        normalize_amount(amount),
        normalize_counterparty(counterparty),
    ]
    # A JSON array, not delimiter-joined text: a delimiter appearing inside
    # a field would otherwise let two different inputs collide.
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
