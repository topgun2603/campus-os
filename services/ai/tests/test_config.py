"""Configuration is refused at startup, not discovered on the first request."""

from __future__ import annotations

import pytest

from ai_gateway.config import ConfigError, Settings

BASE = {
    "AI_SERVICE_TOKEN": "t" * 40,
    "AI_DATABASE_URL": "postgresql://ai_school_ai:pw@127.0.0.1:5432/ai_school",
}


def test_a_laptop_needs_only_a_token_and_a_database() -> None:
    settings = Settings.from_env(BASE)
    assert settings.environment == "development"
    assert settings.model_provider == "fake"
    assert settings.log_format == "pretty"
    assert settings.log_level == "info"
    assert not settings.is_production


@pytest.mark.parametrize("missing", ["AI_SERVICE_TOKEN", "AI_DATABASE_URL"])
def test_a_missing_required_variable_is_named(missing: str) -> None:
    env = {k: v for k, v in BASE.items() if k != missing}
    with pytest.raises(ConfigError, match=missing):
        Settings.from_env(env)


def test_a_blank_token_counts_as_missing() -> None:
    with pytest.raises(ConfigError, match="AI_SERVICE_TOKEN"):
        Settings.from_env({**BASE, "AI_SERVICE_TOKEN": "   "})


def test_the_fake_model_is_refused_in_production() -> None:
    # It would file proposals no real model produced.
    with pytest.raises(ConfigError, match="refused in production"):
        Settings.from_env({**BASE, "APP_ENV": "production"})


def test_a_short_token_is_refused_in_production() -> None:
    with pytest.raises(ConfigError, match="32 characters"):
        Settings.from_env({**BASE, "APP_ENV": "production", "AI_SERVICE_TOKEN": "short"})


def test_an_unknown_provider_is_refused_by_name() -> None:
    with pytest.raises(ConfigError, match="'gpt-anything'"):
        Settings.from_env({**BASE, "AI_MODEL_PROVIDER": "gpt-anything"})


@pytest.mark.parametrize(("name", "value"), [("LOG_FORMAT", "xml"), ("LOG_LEVEL", "chatty")])
def test_unknown_log_settings_are_refused(name: str, value: str) -> None:
    with pytest.raises(ConfigError, match=name):
        Settings.from_env({**BASE, name: value})


def test_the_version_comes_from_app_version_when_set() -> None:
    assert Settings.from_env({**BASE, "APP_VERSION": "abc123"}).version == "abc123"


def test_the_sheet_reader_is_fake_on_a_laptop_and_named_when_unknown() -> None:
    assert Settings.from_env(BASE).sheet_model == "fake"
    with pytest.raises(ConfigError, match="AI_SHEET_MODEL='ocr-vendor'"):
        Settings.from_env({**BASE, "AI_SHEET_MODEL": "ocr-vendor"})


def test_reading_sheets_with_claude_needs_a_key() -> None:
    with pytest.raises(ConfigError, match="AI_SHEET_MODEL=anthropic needs ANTHROPIC_API_KEY"):
        Settings.from_env({**BASE, "AI_SHEET_MODEL": "anthropic"})
    settings = Settings.from_env({**BASE, "AI_SHEET_MODEL": "anthropic", "ANTHROPIC_API_KEY": "k"})
    assert settings.sheet_model == "anthropic"
