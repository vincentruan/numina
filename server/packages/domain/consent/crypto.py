"""Per-lease credential wrapping for the consent lease.

Two layers of Fernet:

1. ``CONSENT_KEK`` (from settings) wraps the *per-lease* key, which is stored in
   ``ConsentLease.wrapped_key_ciphertext``. ``CONSENT_KEK`` must be independent
   of ``SECRET_KEY``; nothing here derives a key from any master secret.
2. The per-lease key wraps the read-only OAuth token, stored in
   ``ConsentLease.wrapped_token``.

Deleting the stored per-lease key ciphertext therefore makes the token
unrecoverable: that deletion is the cryptographic shred.

This module deliberately does not reuse ``packages.storage.config_crypto``:
``decrypt_config`` falls back to a ``SECRET_KEY`` derivation, which would break
the independence the per-lease key requires.
"""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

from packages.core.settings import settings

__all__ = [
    "ConsentCryptoError",
    "generate_wrapping_key",
    "protect_wrapping_key",
    "rewrap_wrapping_key",
    "unprotect_wrapping_key",
    "unwrap_token",
    "wrap_token",
]


class ConsentCryptoError(RuntimeError):
    """Raised when consent credentials cannot be wrapped or unwrapped."""


def _fernet_for(kek: str) -> Fernet:
    if not kek:
        raise ConsentCryptoError("CONSENT_KEK 未配置")
    try:
        return Fernet(kek.encode() if isinstance(kek, str) else kek)
    except (ValueError, TypeError) as exc:
        raise ConsentCryptoError("CONSENT_KEK 不是合法的 Fernet 密钥") from exc


def _consent_fernet() -> Fernet:
    """Fernet over CONSENT_KEK. Never falls back to SECRET_KEY."""
    return _fernet_for(settings.CONSENT_KEK)


def generate_wrapping_key() -> bytes:
    """Generate a fresh random per-lease Fernet key (never derived)."""
    return Fernet.generate_key()


def protect_wrapping_key(wrapping_key: bytes) -> str:
    """Encrypt the per-lease key under CONSENT_KEK for storage."""
    return _consent_fernet().encrypt(wrapping_key).decode()


def unprotect_wrapping_key(wrapped_key_ciphertext: str) -> bytes:
    """Recover the per-lease key from storage. Raises after a shred."""
    try:
        return _consent_fernet().decrypt(wrapped_key_ciphertext.encode())
    except InvalidToken as exc:
        raise ConsentCryptoError("同意租约密钥已失效") from exc


def wrap_token(token: str, wrapping_key: bytes) -> str:
    """Encrypt the read-only OAuth token with the per-lease key."""
    return Fernet(wrapping_key).encrypt(token.encode()).decode()


def unwrap_token(wrapped_token: str, wrapping_key: bytes) -> str:
    """Decrypt the read-only OAuth token. Raises if the key is wrong."""
    try:
        return Fernet(wrapping_key).decrypt(wrapped_token.encode()).decode()
    except InvalidToken as exc:
        raise ConsentCryptoError("邮箱令牌无法解包") from exc


def rewrap_wrapping_key(ciphertext: str, *, old_kek: str, new_kek: str) -> str:
    """Re-wrap a stored per-lease key under a new KEK (key rotation)."""
    try:
        plaintext = _fernet_for(old_kek).decrypt(ciphertext.encode())
    except InvalidToken as exc:
        raise ConsentCryptoError("旧 CONSENT_KEK 无法解包该租约密钥") from exc
    return _fernet_for(new_kek).encrypt(plaintext).decode()
