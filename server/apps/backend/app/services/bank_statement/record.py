"""The minimal record the collection side may retain for a statement.

Only the file name and its SHA-256 are kept. The statement body is never
stored, so nothing here can leak account content after processing.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass


def hash_bytes(data: bytes) -> str:
    """Return the SHA-256 hex digest of ``data``.

    The digest is computed from the bytes in memory, so the caller never needs
    to persist the file to obtain it.
    """
    return hashlib.sha256(data).hexdigest()


@dataclass(frozen=True, slots=True)
class BankStatementRecord:
    """What survives after a statement has been processed."""

    source_filename: str
    sha256: str
