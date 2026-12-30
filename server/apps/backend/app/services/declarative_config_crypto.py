"""Resolve declared PDF open passwords from the encrypted config store.

Passwords are stored under ``env.STATEMENT_PDF_PASSWORDS`` as a Fernet-encrypted
JSON mapping of ``key -> password`` using ``STORAGE_ENCRYPTION_KEY``.
Plaintext is never accepted from the environment or declaration files.
"""

from __future__ import annotations

from typing import Any

from apps.backend.app.config import settings
from packages.core.logging import get_logger
from packages.storage.config_crypto import decrypt_config

logger = get_logger(__name__)


class EncryptedConfigPasswordResolver:
    """Read-only view over encrypted PDF open-password entries."""

    def resolve(self, store: str, key: str) -> str | None:
        if store != "config_crypto":
            return None
        raw = getattr(settings, "STATEMENT_PDF_PASSWORDS", "")
        if not raw:
            return None
        data = decrypt_config(raw)
        if not isinstance(data, dict):
            return None
        value: Any = data.get(key)
        return value if isinstance(value, str) and value else None


config_password_resolver = EncryptedConfigPasswordResolver()
