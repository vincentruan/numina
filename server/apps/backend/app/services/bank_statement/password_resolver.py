"""Resolution of open-password references.

A declaration names a secret by ``(store, key)``; this module turns that
reference into a value at parse time. The production resolver that reads the
encrypted config store arrives with the decryption engine; Wave A ships the
protocol plus an in-memory resolver so the "no plaintext escapes" invariant can
be proven by tests.

A resolved secret must never be logged, embedded in an exception message, or
placed in a model payload.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Protocol, runtime_checkable

from apps.backend.app.services.declarative_config_crypto import (
    config_password_resolver,
)


@runtime_checkable
class PasswordResolver(Protocol):
    """Resolves a password reference to its secret, or ``None`` when unset."""

    def resolve(self, store: str, key: str) -> str | None: ...


class StaticPasswordResolver:
    """In-memory resolver, used by tests and by fixtures.

    Values are supplied explicitly at construction; nothing is read from disk or
    the environment.
    """

    def __init__(self, secrets: Mapping[tuple[str, str], str] | None = None) -> None:
        self._secrets = dict(secrets or {})

    def resolve(self, store: str, key: str) -> str | None:
        return self._secrets.get((store, key))


def default_password_resolver() -> PasswordResolver:
    """Resolve declared references from the encrypted config store."""
    return config_password_resolver
