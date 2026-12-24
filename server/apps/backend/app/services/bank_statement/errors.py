"""Errors raised by the declarative bank statement pipeline.

Every error carries enough locating information (bank, config path, or config
field) that a failed parse points at the declaration that caused it, rather
than failing silently.
"""

from __future__ import annotations

from typing import Any


class AdapterError(Exception):
    """Base class for every bank statement adapter failure."""

    _context_fields: tuple[str, ...] = ()

    def _with_context(self, message: str, **context: Any) -> None:
        self.base_message = message
        for name in self._context_fields:
            value = context.get(name)
            if value is not None:
                setattr(self, name, value)
        self._render()

    def _render(self) -> None:
        parts = [self.base_message]
        for name in self._context_fields:
            value = getattr(self, name, None)
            if value is not None:
                parts.append(f"{name}={value}")
        super().__init__("; ".join(parts))

    def bind_context(self, **context: Any) -> None:
        """Attach locating context to an error raised deeper in the pipeline."""
        for name in self._context_fields:
            if name in context and context[name] is not None:
                setattr(self, name, context[name])
        self._render()


class AdapterConfigError(AdapterError):
    """A declarative adapter configuration is invalid or unusable."""

    _context_fields = ("bank_id", "config_path")

    def __init__(
        self,
        message: str,
        *,
        bank_id: str | None = None,
        config_path: str | None = None,
    ) -> None:
        self._with_context(message, bank_id=bank_id, config_path=config_path)


class AdapterRoutingError(AdapterError):
    """No adapter could be selected for an input file, or the input is unusable."""

    _context_fields = ("magic_signal", "reason", "bank_id")

    def __init__(
        self,
        message: str,
        *,
        magic_signal: str | None = None,
        reason: str | None = None,
        bank_id: str | None = None,
    ) -> None:
        self._with_context(
            message, magic_signal=magic_signal, reason=reason, bank_id=bank_id
        )


class PrivacyGateError(AdapterError):
    """Parsing was refused because the feature is off or consent is missing.

    This is a refusal, not a failure: nothing was parsed and no artifact exists.
    """

    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(reason)


class AdapterExecutionError(AdapterError):
    """An adapter was selected but its declared pipeline could not run."""

    _context_fields = ("bank_id", "config_field")

    def __init__(
        self,
        message: str,
        *,
        bank_id: str | None = None,
        config_field: str | None = None,
    ) -> None:
        self._with_context(message, bank_id=bank_id, config_field=config_field)
