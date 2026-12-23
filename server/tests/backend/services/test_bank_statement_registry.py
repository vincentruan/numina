"""Tests for the declarative bank adapter registry."""

from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from apps.backend.app.services.bank_statement.errors import AdapterConfigError
from apps.backend.app.services.bank_statement.registry import (
    BankAdapterConfig,
    load_registry,
)


def _write_adapter(directory: Path, name: str, data: dict) -> Path:
    path = directory / name
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    return path


def _valid_config(**overrides) -> dict:
    config = {
        "bank_id": "sample_bank",
        "display_name": "Sample Bank",
        "from_pattern": r"^statements@sample\.bank$",
        "subject_pattern": r"Monthly Statement",
        "column_mapping": {"date": "Date", "amount": "Amount", "counterparty": "Memo"},
        "date_format": "%Y-%m-%d",
        "number_format": {"decimal_separator": ".", "thousands_separator": ","},
        "zip_nesting": 0,
        "ocr": {"enabled": False},
        "content_formats": ["pdf_table", "csv"],
        "magic_signatures": ["%PDF-", "csv"],
    }
    config.update(overrides)
    return config


class TestLoadRegistry:
    def test_loads_valid_yaml_configs(self, tmp_path: Path):
        _write_adapter(tmp_path, "sample_bank.yaml", _valid_config())

        configs = load_registry(tmp_path)

        assert len(configs) == 1
        assert configs[0].bank_id == "sample_bank"
        assert configs[0].content_formats == ["pdf_table", "csv"]
        assert configs[0].zip_nesting == 0

    def test_rejects_missing_required_field(self, tmp_path: Path):
        data = _valid_config()
        del data["column_mapping"]
        _write_adapter(tmp_path, "broken.yaml", data)

        with pytest.raises(AdapterConfigError, match="column_mapping"):
            load_registry(tmp_path)

    def test_rejects_duplicate_bank_id(self, tmp_path: Path):
        _write_adapter(tmp_path, "a.yaml", _valid_config())
        _write_adapter(tmp_path, "b.yaml", _valid_config())

        with pytest.raises(AdapterConfigError, match="bank_id"):
            load_registry(tmp_path)

    def test_rejects_plaintext_password_in_reference(self, tmp_path: Path):
        _write_adapter(
            tmp_path, "plain.yaml", _valid_config(password_reference="hunter2")
        )

        with pytest.raises(AdapterConfigError) as exc_info:
            load_registry(tmp_path)
        assert "hunter2" not in str(exc_info.value)

    def test_rejects_plaintext_password_key(self, tmp_path: Path):
        _write_adapter(tmp_path, "plain.yaml", _valid_config(password="hunter2"))

        with pytest.raises(AdapterConfigError) as exc_info:
            load_registry(tmp_path)
        assert "hunter2" not in str(exc_info.value)

    def test_accepts_secret_reference(self, tmp_path: Path):
        _write_adapter(
            tmp_path,
            "secure.yaml",
            _valid_config(
                password_reference={"store": "config_crypto", "key": "bank_pw"}
            ),
        )

        configs = load_registry(tmp_path)

        assert configs[0].password_reference is not None
        assert configs[0].password_reference.store == "config_crypto"
        assert configs[0].password_reference.key == "bank_pw"

    def test_rejects_unknown_secret_store(self, tmp_path: Path):
        _write_adapter(
            tmp_path,
            "bad_store.yaml",
            _valid_config(password_reference={"store": "unknown", "key": "bank_pw"}),
        )

        with pytest.raises(AdapterConfigError, match="store"):
            load_registry(tmp_path)

    def test_bank_adapter_config_rejects_empty_formats(self):
        with pytest.raises(ValidationError):
            BankAdapterConfig.model_validate(_valid_config(content_formats=[]))
