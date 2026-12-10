"""Typed environment configuration. Fails fast at startup on invalid values."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

Effort = Literal["low", "medium", "high", "xhigh", "max"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ai_service_token: SecretStr = Field(min_length=16)
    llm_provider: Literal["fake", "anthropic"] = "fake"
    anthropic_api_key: SecretStr | None = None

    ai_model_interview: str = "claude-opus-5-5"
    ai_effort_interview: Effort = "low"
    ai_effort_planning: Effort = "medium"
    ai_model_extraction: str = "claude-opus-5-5"
    ai_effort_extraction: Effort = "high"
    ai_model_generation: str = "claude-opus-5-5"
    ai_effort_generation: Effort = "high"
    ai_model_assistant: str = "claude-opus-5-5"
    ai_effort_assistant: Effort = "medium"

    # Server-side refusal fallback (beta). Applies only on the Anthropic provider.
    llm_server_fallback: bool = True
    llm_timeout_seconds: float = 120.0

    embedding_model: str = "BAAI/bge-small-en-v1.5"

    @model_validator(mode="after")
    def _require_key_for_anthropic(self) -> "Settings":
        if self.llm_provider == "anthropic" and not (
            self.anthropic_api_key and self.anthropic_api_key.get_secret_value()
        ):
            raise ValueError("ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
