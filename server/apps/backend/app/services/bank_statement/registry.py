"""Declarative bank adapter registry.

Each supported bank is described by one YAML document rather than by bespoke
parsing code. The generic interpreter in :mod:`interpreter` reads these
declarations and executes them, so adding a bank means adding configuration
plus a golden fixture, not changing parser code.

Open passwords appear here only as a reference to a secure store entry; the
registry rejects any plaintext credential so it can never reach a config file,
a log line, or a model prompt.
"""

from __future__ import annotations

from pathlib import Path

import yaml
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from packages.core.logging import get_logger

from .errors import AdapterConfigError
from .taxonomy import (
    REQUIRED_TRANSACTION_FIELDS,
    SIGNATURE_TO_SIGNAL,
    TRANSACTION_FIELDS,
    ContentFormat,
)

logger = get_logger(__name__)

# Secure stores a password reference may point at. An unknown store name is a
# configuration error: it would otherwise resolve to nothing at decrypt time.
ALLOWED_SECRET_STORES = frozenset({"config_crypto"})

# Keys that would carry a literal credential rather than a reference to one.
_PLAINTEXT_PASSWORD_KEYS = frozenset(
    {"password", "open_password", "pdf_password", "passwd"}
)

# Statement-level balance roles a declaration may map to a row label.
BALANCE_SUMMARY_FIELDS = frozenset(
    {"opening_balance", "closing_balance", "debit_total", "credit_total"}
)


class SecretReference(BaseModel):
    """A pointer to a credential held in a secure store, never the credential."""

    model_config = ConfigDict(extra="forbid")

    store: str = Field(description="Secure store holding the secret.")
    key: str = Field(description="Entry name within that store.")

    @field_validator("store")
    @classmethod
    def _validate_store(cls, value: str) -> str:
        if value not in ALLOWED_SECRET_STORES:
            raise ValueError(f"unknown secure store {value!r}")
        return value


class OcrSettings(BaseModel):
    """Whether OCR is required for this bank."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = False


class NumberFormat(BaseModel):
    """Digit separators used by this bank's amounts."""

    model_config = ConfigDict(extra="forbid")

    decimal_separator: str = "."
    thousands_separator: str | None = ","


class BankAdapterConfig(BaseModel):
    """One bank's declarative recognition and parsing rules."""

    model_config = ConfigDict(extra="forbid")

    bank_id: str
    display_name: str
    from_pattern: str
    subject_pattern: str
    # Maps a canonical transaction field to the column header used in the file.
    column_mapping: dict[str, str]
    date_format: str
    number_format: NumberFormat = Field(default_factory=NumberFormat)
    zip_nesting: int = Field(default=0, ge=0)
    ocr: OcrSettings = Field(default_factory=OcrSettings)
    password_reference: SecretReference | None = None
    content_formats: list[ContentFormat]
    magic_signatures: list[str]
    # Maps a statement-level balance role to the label printed next to the
    # value in the statement rows. Absent means balances are not extracted.
    balance_summary: dict[str, str] | None = None

    @field_validator(
        "bank_id", "display_name", "from_pattern", "subject_pattern", "date_format"
    )
    @classmethod
    def _require_non_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("field must not be blank")
        return value

    @field_validator("column_mapping")
    @classmethod
    def _require_core_columns(cls, value: dict[str, str]) -> dict[str, str]:
        missing = REQUIRED_TRANSACTION_FIELDS - value.keys()
        if missing:
            raise ValueError(
                f"column_mapping missing required fields: {sorted(missing)}"
            )
        unknown = value.keys() - TRANSACTION_FIELDS
        if unknown:
            raise ValueError(f"column_mapping unknown fields: {sorted(unknown)}")
        return value

    @field_validator("content_formats")
    @classmethod
    def _require_formats(cls, value: list[ContentFormat]) -> list[ContentFormat]:
        if not value:
            raise ValueError("content_formats must declare at least one format")
        return value

    @field_validator("magic_signatures")
    @classmethod
    def _require_known_signatures(cls, value: list[str]) -> list[str]:
        if not value:
            raise ValueError("magic_signatures must declare at least one signature")
        unknown = set(value) - SIGNATURE_TO_SIGNAL.keys()
        if unknown:
            raise ValueError(f"unknown magic signatures: {sorted(unknown)}")
        return value

    @field_validator("balance_summary")
    @classmethod
    def _require_known_balance_roles(
        cls, value: dict[str, str] | None
    ) -> dict[str, str] | None:
        if value is None:
            return value
        unknown = value.keys() - BALANCE_SUMMARY_FIELDS
        if unknown:
            raise ValueError(f"balance_summary unknown roles: {sorted(unknown)}")
        seen: set[str] = set()
        for role, label in value.items():
            normalized = label.strip().casefold()
            if not normalized:
                raise ValueError(f"balance_summary label for {role!r} must not be blank")
            if normalized in seen:
                raise ValueError(f"balance_summary duplicate label {label!r}")
            seen.add(normalized)
        return value

    @model_validator(mode="before")
    @classmethod
    def _reject_plaintext_credentials(cls, data: object) -> object:
        """Reject literal credentials anywhere in the declaration.

        A bare string for ``password_reference`` is the common mistake; a
        top-level ``password``-shaped key is the other. Both are refused before
        any value is echoed, so the secret never reaches a log line.
        """
        if not isinstance(data, dict):
            return data
        leaked = sorted(_PLAINTEXT_PASSWORD_KEYS & {str(key).lower() for key in data})
        if leaked:
            raise ValueError(f"plaintext credential keys are not allowed: {leaked}")
        reference = data.get("password_reference")
        if reference is not None and not isinstance(reference, dict | SecretReference):
            raise ValueError(
                "password_reference must be a {store, key} reference, not a literal value"
            )
        return data


def _load_adapter_file(path: Path) -> BankAdapterConfig:
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise AdapterConfigError(
            f"adapter config is not valid YAML: {exc}", config_path=str(path)
        ) from exc
    if not isinstance(raw, dict):
        raise AdapterConfigError(
            "adapter config must be a mapping", config_path=str(path)
        )
    try:
        return BankAdapterConfig.model_validate(raw)
    except ValidationError as exc:
        fields = sorted(
            {".".join(str(part) for part in error["loc"]) for error in exc.errors()}
        )
        raise AdapterConfigError(
            f"invalid adapter config (fields: {', '.join(fields)})",
            config_path=str(path),
        ) from None


def load_registry(config_dir: str | Path) -> list[BankAdapterConfig]:
    """Load every adapter declaration in ``config_dir``.

    Raises:
        AdapterConfigError: a declaration is invalid, or two declarations claim
            the same ``bank_id``.
    """
    directory = Path(config_dir)
    if not directory.is_dir():
        raise AdapterConfigError(f"adapter config directory not found: {directory}")

    configs: list[BankAdapterConfig] = []
    seen: dict[str, Path] = {}
    for path in sorted(directory.glob("*.yaml")):
        config = _load_adapter_file(path)
        if config.bank_id in seen:
            raise AdapterConfigError(
                "duplicate bank_id "
                f"{config.bank_id!r} in {path.name} and {seen[config.bank_id].name}",
                bank_id=config.bank_id,
                config_path=str(path),
            )
        seen[config.bank_id] = path
        configs.append(config)

    logger.debug("loaded %d bank adapter configs from %s", len(configs), directory)
    return configs


def default_registry_dir() -> Path:
    """Directory holding the bundled adapter declarations."""
    return Path(__file__).parent / "adapters"


def load_custom_registry() -> list[BankAdapterConfig]:
    """Load family-provided bank declarations from ``DATA_ROOT/bank_adapters``.

    Deployments add real bank declarations as YAML plus golden fixtures without
    changing parser code; declarations that collide with bundled bank IDs are
    rejected rather than silently shadowing a fixture-backed adapter.
    """
    from packages.core.settings import settings

    root = Path(settings.DATA_ROOT).expanduser() if settings.DATA_ROOT else Path.home() / ".numina" / "data"
    custom_dir = root / "bank_adapters"
    if not custom_dir.is_dir():
        return []
    bundled = {config.bank_id for config in load_registry(default_registry_dir())}
    configs = load_registry(custom_dir)
    for config in configs:
        if config.bank_id in bundled:
            raise AdapterConfigError(
                f"custom bank_id {config.bank_id!r} collides with a bundled declaration",
                bank_id=config.bank_id,
            )
    return configs
