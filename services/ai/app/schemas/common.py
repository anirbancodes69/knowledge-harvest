from typing import Literal

from pydantic import BaseModel

RunStatus = Literal["succeeded", "failed", "validation_failed", "refused"]


class AiRun(BaseModel):
    """Provenance and cost of one workflow call. The api persists this to ai_runs."""

    model: str
    prompt_version: str
    status: RunStatus = "succeeded"
    effort: str
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_creation_tokens: int = 0
    cost_usd: float | None = None
    llm_calls: int = 1
    latency_ms: int = 0
    stop_reason: str = ""
    fallback_used: bool = False


class CaseContext(BaseModel):
    title: str
    domain: str
    objective: str
    context_notes: str | None = None


class ExpertContext(BaseModel):
    name: str
    role_title: str | None = None


class TranscriptTurn(BaseModel):
    seq: int
    speaker: Literal["interviewer", "expert"]
    content: str
