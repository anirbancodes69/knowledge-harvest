"""LLM boundary. Workflows depend on this interface, never on the Anthropic SDK directly,
so tests run against deterministic fakes."""

from dataclasses import dataclass, field
from typing import Protocol, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_creation_tokens: int = 0

    def add(self, other: "Usage") -> None:
        self.input_tokens += other.input_tokens
        self.output_tokens += other.output_tokens
        self.cache_read_tokens += other.cache_read_tokens
        self.cache_creation_tokens += other.cache_creation_tokens


@dataclass
class LLMMeta:
    """What one LLM call cost and how it ended. Also attached to errors, because failed calls bill too."""

    model: str
    effort: str
    stop_reason: str = ""
    usage: Usage = field(default_factory=Usage)
    latency_ms: int = 0
    llm_calls: int = 1
    fallback_used: bool = False


@dataclass
class LLMResult[T]:
    parsed: T
    meta: LLMMeta


class LLMError(Exception):
    def __init__(self, message: str, meta: LLMMeta | None = None) -> None:
        super().__init__(message)
        self.meta = meta


class LLMRefusal(LLMError):
    """Model declined the request (stop_reason == 'refusal'), after any server-side fallback."""


class LLMTruncated(LLMError):
    """Output hit max_tokens before completing."""


class LLMOutputInvalid(LLMError):
    """Response was not valid JSON for the requested schema."""


class LLMUpstreamError(LLMError):
    """Transport/API failure after SDK retries."""

    def __init__(self, message: str, meta: LLMMeta | None = None, status_code: int | None = None):
        super().__init__(message, meta)
        self.status_code = status_code


class LLMClient(Protocol):
    async def generate_structured(
        self,
        *,
        model: str,
        effort: str,
        system: str,
        user: str,
        output_schema: type[T],
        max_tokens: int,
    ) -> LLMResult[T]: ...
