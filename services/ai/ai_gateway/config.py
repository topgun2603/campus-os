"""Configuration, from the environment and nowhere else.

Read once at startup into a frozen object, and validated there: a service that
starts with a bad configuration and fails on its first request has hidden the
problem until somebody is relying on it.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

from . import __version__


class ConfigError(Exception):
    """The environment cannot run this service. The message says which variable."""


#: Where a deployed environment runs. Anything else is a laptop or CI.
PRODUCTION = "production"

#: The only model provider that exists until a real one is an item of its own.
FAKE_PROVIDER = "fake"
KNOWN_PROVIDERS = frozenset({FAKE_PROVIDER})

#: Who drafts paper questions the bank cannot supply (S4-AI-04, ADR 0016).
ANTHROPIC = "anthropic"
PAPER_MODELS = frozenset({FAKE_PROVIDER, ANTHROPIC})
#: What embeds a retrieval query. Must match what embedded the bank.
EMBEDDERS = frozenset({"fake", "e5"})

LOG_FORMATS = frozenset({"json", "pretty"})
LOG_LEVELS = frozenset({"debug", "info", "warning", "error"})


@dataclass(frozen=True)
class Settings:
    """Everything the service reads from its environment."""

    #: postgresql:// as campus_os_ai. Never the API's role and never the owner;
    #: the store checks that on startup rather than trusting this string.
    database_url: str
    #: The bearer token the API presents. The service is internal: only the
    #: API calls it, and the API is where a person's identity and permissions
    #: are checked.
    service_token: str
    model_provider: str
    environment: str
    log_format: str
    log_level: str
    version: str
    #: AI_PAPER_MODEL: "fake" (deterministic, refused in production) or
    #: "anthropic" (Claude, through the official SDK; needs ANTHROPIC_API_KEY).
    paper_model: str = FAKE_PROVIDER
    #: AI_EMBEDDER: "fake" or "e5" (multilingual-e5-base, ADR 0016).
    embedder: str = "fake"
    #: AI_SHEET_MODEL: who reads answer sheets (S4-AI-05, ADR 0017). "fake" or
    #: "anthropic", as AI_PAPER_MODEL.
    sheet_model: str = FAKE_PROVIDER
    #: AI_LESSON_MODEL: who writes a lesson's notes and quiz (S4-AI-07).
    #: "fake" (refused in production) or "anthropic" (needs ANTHROPIC_API_KEY).
    lesson_model: str = FAKE_PROVIDER
    #: AI_READING_MODEL: who writes an AI reading of a pupil (S4-AI-11).
    #: "fake" (refused in production) or "anthropic" (needs ANTHROPIC_API_KEY).
    reading_model: str = FAKE_PROVIDER
    #: AI_MODEL_TIMEOUT_SECONDS: one model call, before the SDK's one retry.
    model_timeout_seconds: float = 60.0

    @property
    def is_production(self) -> bool:
        return self.environment == PRODUCTION

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        source = os.environ if env is None else env

        def read(name: str, default: str = "") -> str:
            return source.get(name, default).strip()

        environment = read("APP_ENV", "development") or "development"
        is_production = environment == PRODUCTION

        token = read("AI_SERVICE_TOKEN")
        if not token:
            raise ConfigError(
                "AI_SERVICE_TOKEN is not set. It is the bearer token the API presents; "
                "without it nothing can tell the API from anybody else on the network."
            )
        if is_production and len(token) < 32:
            raise ConfigError("AI_SERVICE_TOKEN must be at least 32 characters in production.")

        provider = read("AI_MODEL_PROVIDER", FAKE_PROVIDER) or FAKE_PROVIDER
        if provider not in KNOWN_PROVIDERS:
            raise ConfigError(
                f"AI_MODEL_PROVIDER={provider!r} is not a provider this service has. "
                f"Known: {', '.join(sorted(KNOWN_PROVIDERS))}."
            )
        if is_production and provider == FAKE_PROVIDER:
            # The fake is deterministic and honest about being fake (its model
            # name says so on every row), but a school would still see a
            # queue of proposals nobody's model made. Refused, not warned.
            raise ConfigError(
                "AI_MODEL_PROVIDER=fake is refused in production: it would file "
                "proposals no real model produced."
            )

        database_url = read("AI_DATABASE_URL")
        if not database_url:
            raise ConfigError(
                "AI_DATABASE_URL is not set. It connects as campus_os_ai - the role that "
                "can write ai_proposal and nothing else (see .env.example)."
            )

        log_format = read("LOG_FORMAT") or ("json" if is_production else "pretty")
        if log_format not in LOG_FORMATS:
            raise ConfigError(f"LOG_FORMAT must be one of {', '.join(sorted(LOG_FORMATS))}.")

        log_level = (read("LOG_LEVEL") or "info").lower()
        if log_level not in LOG_LEVELS:
            raise ConfigError(f"LOG_LEVEL must be one of {', '.join(sorted(LOG_LEVELS))}.")

        paper_model = read("AI_PAPER_MODEL", FAKE_PROVIDER) or FAKE_PROVIDER
        if paper_model not in PAPER_MODELS:
            raise ConfigError(
                f"AI_PAPER_MODEL={paper_model!r} is not one this service has. "
                f"Known: {', '.join(sorted(PAPER_MODELS))}."
            )
        if paper_model == ANTHROPIC and not (
            read("ANTHROPIC_API_KEY") or read("ANTHROPIC_AUTH_TOKEN")
        ):
            raise ConfigError(
                "AI_PAPER_MODEL=anthropic needs ANTHROPIC_API_KEY. It is a secret: inject it "
                "the way AI_DATABASE_URL is, never commit it."
            )
        sheet_model = read("AI_SHEET_MODEL", FAKE_PROVIDER) or FAKE_PROVIDER
        if sheet_model not in PAPER_MODELS:
            raise ConfigError(
                f"AI_SHEET_MODEL={sheet_model!r} is not one this service has. "
                f"Known: {', '.join(sorted(PAPER_MODELS))}."
            )
        if sheet_model == ANTHROPIC and not (
            read("ANTHROPIC_API_KEY") or read("ANTHROPIC_AUTH_TOKEN")
        ):
            raise ConfigError(
                "AI_SHEET_MODEL=anthropic needs ANTHROPIC_API_KEY. It is a secret: inject it "
                "the way AI_DATABASE_URL is, never commit it."
            )
        if is_production and sheet_model == FAKE_PROVIDER:
            raise ConfigError(
                "AI_SHEET_MODEL cannot be fake in production: a teacher would be shown marks no "
                "real model read."
            )
        lesson_model = read("AI_LESSON_MODEL", FAKE_PROVIDER) or FAKE_PROVIDER
        if lesson_model not in PAPER_MODELS:
            raise ConfigError(
                f"AI_LESSON_MODEL={lesson_model!r} is not one this service has. "
                f"Known: {', '.join(sorted(PAPER_MODELS))}."
            )
        if lesson_model == ANTHROPIC and not (
            read("ANTHROPIC_API_KEY") or read("ANTHROPIC_AUTH_TOKEN")
        ):
            raise ConfigError(
                "AI_LESSON_MODEL=anthropic needs ANTHROPIC_API_KEY. It is a secret: inject it "
                "the way AI_DATABASE_URL is, never commit it."
            )
        if is_production and lesson_model == FAKE_PROVIDER:
            raise ConfigError(
                "AI_LESSON_MODEL cannot be fake in production: a school would be shown notes "
                "and questions no real model wrote."
            )
        reading_model = read("AI_READING_MODEL", FAKE_PROVIDER) or FAKE_PROVIDER
        if reading_model not in PAPER_MODELS:
            raise ConfigError(
                f"AI_READING_MODEL={reading_model!r} is not one this service has. "
                f"Known: {', '.join(sorted(PAPER_MODELS))}."
            )
        if reading_model == ANTHROPIC and not (
            read("ANTHROPIC_API_KEY") or read("ANTHROPIC_AUTH_TOKEN")
        ):
            raise ConfigError(
                "AI_READING_MODEL=anthropic needs ANTHROPIC_API_KEY. It is a secret: inject it "
                "the way AI_DATABASE_URL is, never commit it."
            )
        if is_production and reading_model == FAKE_PROVIDER:
            raise ConfigError(
                "AI_READING_MODEL cannot be fake in production: a teacher would be shown a "
                "reading of a pupil no real model wrote."
            )
        embedder = read("AI_EMBEDDER", "fake") or "fake"
        if embedder not in EMBEDDERS:
            raise ConfigError(f"AI_EMBEDDER must be one of {', '.join(sorted(EMBEDDERS))}.")
        if is_production and (paper_model == FAKE_PROVIDER or embedder == "fake"):
            raise ConfigError(
                "AI_PAPER_MODEL and AI_EMBEDDER cannot be fake in production: a school would "
                "be shown questions and rankings no real model produced."
            )
        try:
            timeout = float(read("AI_MODEL_TIMEOUT_SECONDS") or "60")
        except ValueError as e:
            raise ConfigError("AI_MODEL_TIMEOUT_SECONDS must be a number of seconds.") from e
        if not 1 <= timeout <= 600:
            raise ConfigError("AI_MODEL_TIMEOUT_SECONDS must be between 1 and 600.")

        return cls(
            database_url=database_url,
            service_token=token,
            model_provider=provider,
            environment=environment,
            log_format=log_format,
            log_level=log_level,
            version=read("APP_VERSION") or __version__,
            paper_model=paper_model,
            embedder=embedder,
            model_timeout_seconds=timeout,
            sheet_model=sheet_model,
            lesson_model=lesson_model,
            reading_model=reading_model,
        )
