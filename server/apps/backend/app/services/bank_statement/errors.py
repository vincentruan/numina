"""Errors raised by the declarative bank statement pipeline.

Every error carries enough locating information (bank, config path, or config
field) that a failed parse points at the declaration that caused it, rather
than failing silently.
"""


class AdapterError(Exception):
    """Base class for every bank statement adapter failure."""


class AdapterConfigError(AdapterError):
    """A declarative adapter configuration is invalid or unusable."""

    def __init__(
        self,
        message: str,
        *,
        bank_id: str | None = None,
        config_path: str | None = None,
    ) -> None:
        self.bank_id = bank_id
        self.config_path = config_path
        parts = [message]
        if bank_id:
            parts.append(f"bank_id={bank_id}")
        if config_path:
            parts.append(f"config_path={config_path}")
        super().__init__("; ".join(parts))


class AdapterRoutingError(AdapterError):
    """No adapter could be selected for an input file, or the input is unusable."""

    def __init__(self, message: str, *, magic_signal: str | None = None) -> None:
        self.magic_signal = magic_signal
        parts = [message]
        if magic_signal:
            parts.append(f"magic_signal={magic_signal}")
        super().__init__("; ".join(parts))


class PrivacyGateError(AdapterError):
    """Parsing was refused because the feature is off or consent is missing.

    This is a refusal, not a failure: nothing was parsed and no artifact exists.
    """

    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(reason)


class AdapterExecutionError(AdapterError):
    """An adapter was selected but its declared pipeline could not run."""

    def __init__(
        self,
        message: str,
        *,
        bank_id: str | None = None,
        config_field: str | None = None,
    ) -> None:
        self.bank_id = bank_id
        self.config_field = config_field
        parts = [message]
        if bank_id:
            parts.append(f"bank_id={bank_id}")
        if config_field:
            parts.append(f"config_field={config_field}")
        super().__init__("; ".join(parts))
