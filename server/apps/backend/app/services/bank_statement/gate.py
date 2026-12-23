"""Deny-by-default gate for statement collection and parsing.

Nothing is parsed unless the feature has been explicitly turned on *and* the
family has agreed to the privacy agreement. Both facts live on the collection
side; this module only defines the proof that they hold, so the parser can
refuse when it is not given one.

A gate is constructed only through :func:`PrivacyGate.enable`, which requires
the consent confirmation to be stated explicitly. There is no default-on
constructor: an absent gate means refusal, never permission.
"""

from __future__ import annotations

from dataclasses import dataclass

from .errors import PrivacyGateError


@dataclass(frozen=True, slots=True)
class PrivacyGate:
    """Proof that the feature is enabled and the privacy agreement is agreed."""

    enabled: bool
    consent_granted: bool

    @classmethod
    def enable(cls, *, consent_granted: bool) -> PrivacyGate:
        """Build the gate for an explicitly enabled feature.

        ``consent_granted`` must be passed as a keyword so a caller cannot
        enable the gate by accident from a positional truthy value.
        """
        if not consent_granted:
            raise PrivacyGateError(
                "privacy agreement has not been accepted; statement import stays off"
            )
        return cls(enabled=True, consent_granted=True)

    def require_open(self) -> None:
        """Raise unless the feature is enabled and consent has been granted."""
        if not self.enabled:
            raise PrivacyGateError("statement import is not enabled")
        if not self.consent_granted:
            raise PrivacyGateError(
                "privacy agreement has not been accepted; statement import stays off"
            )
