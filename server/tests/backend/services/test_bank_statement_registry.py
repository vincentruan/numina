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
from tests.backend.services.bank_statement_conftest import config_dict


def _write_adapter(directory: Path, name: str, data: dict) -> Path:
    path = directory / name
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    return path


class TestLoadRegistry:
    def test_loads_valid_yaml_configs(self, tmp_path: Path):
        _write_adapter(tmp_path, "sample_bank.yaml", config_dict())

        configs = load_registry(tmp_path)

        assert len(configs) == 1
        assert configs[0].bank_id == "sample_bank"
        assert configs[0].content_formats == ["pdf_table", "csv"]
        assert configs[0].zip_nesting == 0

    def test_rejects_missing_required_field(self, tmp_path: Path):
        data = config_dict()
        del data["column_mapping"]
        _write_adapter(tmp_path, "broken.yaml", data)

        with pytest.raises(AdapterConfigError, match="column_mapping"):
            load_registry(tmp_path)

    def test_rejects_duplicate_bank_id(self, tmp_path: Path):
        _write_adapter(tmp_path, "a.yaml", config_dict())
        _write_adapter(tmp_path, "b.yaml", config_dict())

        with pytest.raises(AdapterConfigError, match="bank_id"):
            load_registry(tmp_path)

    def test_rejects_plaintext_password_in_reference(self, tmp_path: Path):
        _write_adapter(
            tmp_path, "plain.yaml", config_dict(password_reference="hunter2")
        )

        with pytest.raises(AdapterConfigError) as exc_info:
            load_registry(tmp_path)
        assert "hunter2" not in str(exc_info.value)

    def test_rejects_plaintext_password_key(self, tmp_path: Path):
        _write_adapter(tmp_path, "plain.yaml", config_dict(password="hunter2"))

        with pytest.raises(AdapterConfigError) as exc_info:
            load_registry(tmp_path)
        assert "hunter2" not in str(exc_info.value)

    def test_accepts_secret_reference(self, tmp_path: Path):
        _write_adapter(
            tmp_path,
            "secure.yaml",
            config_dict(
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
            config_dict(password_reference={"store": "unknown", "key": "bank_pw"}),
        )

        with pytest.raises(AdapterConfigError, match="store"):
            load_registry(tmp_path)

    def test_bank_adapter_config_rejects_empty_formats(self):
        with pytest.raises(ValidationError):
            BankAdapterConfig.model_validate(config_dict(content_formats=[]))

    @pytest.mark.parametrize(
        "field",
        [
            "bank_id",
            "display_name",
            "from_pattern",
            "subject_pattern",
            "date_format",
        ],
    )
    def test_rejects_blank_required_fields(self, field):
        with pytest.raises(ValidationError, match="blank"):
            BankAdapterConfig.model_validate(config_dict(**{field: "   "}))

    def test_rejects_empty_magic_signatures(self):
        with pytest.raises(ValidationError, match="magic_signatures"):
            BankAdapterConfig.model_validate(config_dict(magic_signatures=[]))

    def test_rejects_unknown_magic_signature(self):
        with pytest.raises(ValidationError, match="unknown magic signatures"):
            BankAdapterConfig.model_validate(
                config_dict(magic_signatures=["not-a-signature"])
            )

    def test_rejects_unknown_column_mapping_field(self):
        with pytest.raises(ValidationError, match="unknown fields"):
            BankAdapterConfig.model_validate(
                config_dict(
                    column_mapping={"date": "Date", "amount": "Amount", "bogus": "X"}
                )
            )


class TestBalanceSummaryConfig:
    def test_accepts_known_balance_roles(self):
        config = BankAdapterConfig.model_validate(
            config_dict(
                balance_summary={
                    "opening_balance": "Opening Balance",
                    "closing_balance": "Closing Balance",
                    "debit_total": "Debit Total",
                    "credit_total": "Credit Total",
                }
            )
        )

        assert config.balance_summary is not None
        assert config.balance_summary["opening_balance"] == "Opening Balance"

    def test_rejects_unknown_balance_role(self):
        with pytest.raises(ValidationError, match="balance_summary unknown roles"):
            BankAdapterConfig.model_validate(
                config_dict(balance_summary={"ending_balance": "Ending"})
            )

    def test_rejects_blank_balance_label(self):
        with pytest.raises(ValidationError, match="must not be blank"):
            BankAdapterConfig.model_validate(
                config_dict(balance_summary={"opening_balance": "   "})
            )


    def test_rejects_duplicate_balance_labels(self):
        with pytest.raises(ValidationError, match="duplicate label"):
            BankAdapterConfig.model_validate(
                config_dict(
                    balance_summary={
                        "opening_balance": "Balance",
                        "closing_balance": "balance ",
                    }
                )
            )
