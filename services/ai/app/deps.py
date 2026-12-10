from functools import lru_cache

from fastapi import Depends

from app.config import Settings, get_settings
from app.llm.base import LLMClient


@lru_cache
def _build(provider: str, api_key: str | None, fallback: bool, timeout: float) -> LLMClient:
    if provider == "anthropic":
        from app.llm.anthropic_client import AnthropicLLMClient

        return AnthropicLLMClient(api_key, use_fallback=fallback, timeout=timeout)
    from app.llm.fake import DemoLLMClient

    return DemoLLMClient()


def get_llm(settings: Settings = Depends(get_settings)) -> LLMClient:
    key = settings.anthropic_api_key.get_secret_value() if settings.anthropic_api_key else None
    return _build(settings.llm_provider, key, settings.llm_server_fallback, settings.llm_timeout_seconds)
