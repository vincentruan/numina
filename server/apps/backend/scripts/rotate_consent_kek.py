"""CLI: rotate the consent-lease KEK over every live lease.

Usage:
    cd server
    uv run python -m apps.backend.scripts.rotate_consent_kek --old-kek <OLD> --new-kek <NEW>
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent.parent))

import apps.backend.app.models  # noqa: F401
from apps.backend.app.database import SessionLocal
from packages.domain.consent.service import rotate_consent_kek


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Rotate CONSENT_KEK over live consent leases."
    )
    parser.add_argument(
        "--old-kek", required=True, help="Current CONSENT_KEK (Fernet key)."
    )
    parser.add_argument(
        "--new-kek", required=True, help="Replacement CONSENT_KEK (Fernet key)."
    )
    args = parser.parse_args(argv)

    db = SessionLocal()
    try:
        rotated = rotate_consent_kek(db, old_kek=args.old_kek, new_kek=args.new_kek)
        db.commit()
    finally:
        db.close()

    print(f"同意租约 KEK 轮换完成: {rotated} 份有效租约已重新包裹")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
