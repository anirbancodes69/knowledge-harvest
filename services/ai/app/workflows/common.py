"""Shared plumbing for workflows: validation retry, usage accounting, error mapping."""

from collections.abc import Callable
from dataclasses import dataclass

from app.llm.base import (
    LLMClient,
    LLMError,
    LLMMeta,
    LLMOutputInvalid,
    LLMRefusal,
    LLMTruncated,
    LLMUpstreamError,
    T,
)
from app.pricing import estimate_cost_usd
from app.schemas.common import AiRun, RunStatus


class WorkflowError(Exception):
    """A workflow failed. Carries an HTTP status, a stable code and the (billed) run record."""

    def __init__(self, status: int, code: str, detail: str, ai_run: AiRun) -> None:
        super().__init__(detail)
        self.status = status
        self.code = code
        self.detail = detail
        self.ai_run = ai_run


def build_ai_run(meta: LLMMeta, prompt_version: str, status: RunStatus = "succeeded") -> AiRun:
    return AiRun(
        model=meta.model,
        prompt_version=prompt_version,
        status=status,
        effort=meta.effort,
        input_tokens=meta.usage.input_tokens,
        output_tokens=meta.usage.output_tokens,
        cache_read_tokens=meta.usage.cache_read_tokens,
        cache_creation_tokens=meta.usage.cache_creation_tokens,
        cost_usd=estimate_cost_usd(meta.model, meta.usage),
        llm_calls=meta.llm_calls,
        latency_ms=meta.latency_ms,
        stop_reason=meta.stop_reason,
        fallback_used=meta.fallback_used,
    )


def _merge(total: LLMMeta | None, new: LLMMeta | None, model: str, effort: str) -> LLMMeta:
    if total is None:
        total = LLMMeta(model=model, effort=effort, llm_calls=0)
    if new is None:
        total.llm_calls += 1  # an attempt was made even if the error carried no metadata
    else:
        total.usage.add(new.usage)
        total.latency_ms += new.latency_ms
        total.llm_calls += new.llm_calls
        total.stop_reason = new.stop_reason
        total.fallback_used = total.fallback_used or new.fallback_used
        total.model = new.model or total.model  # the model that actually served the last call
    return total


@dataclass
class Structured[T]:
    parsed: T
    ai_run: AiRun


async def structured_call(
    llm: LLMClient,
    *,
    prompt_version: str,
    model: str,
    effort: str,
    system: str,
    user: str,
    schema: type[T],
    max_tokens: int,
    validate: Callable[[T], list[str]] | None = None,
    max_attempts: int = 2,
) -> Structured[T]:
    """One LLM call with schema enforcement, deterministic validation, and ONE corrective retry.

    The retry shows the model its own validation errors. Usage from every attempt is summed so the
    recorded cost is the real cost of the workflow call.
    """
    total: LLMMeta | None = None
    prompt = user
    issues: list[str] = []

    for _ in range(max_attempts):
        try:
            res = await llm.generate_structured(
                model=model,
                effort=effort,
                system=system,
                user=prompt,
                output_schema=schema,
                max_tokens=max_tokens,
            )
            total = _merge(total, res.meta, model, effort)
            issues = validate(res.parsed) if validate else []
            if not issues:
                return Structured(res.parsed, build_ai_run(total, prompt_version))
        except LLMOutputInvalid as e:
            total = _merge(total, e.meta, model, effort)
            issues = [str(e)]
        except LLMRefusal as e:
            total = _merge(total, e.meta, model, effort)
            raise WorkflowError(
                409, "AI_REFUSED", str(e), build_ai_run(total, prompt_version, "refused")
            ) from e
        except LLMTruncated as e:
            total = _merge(total, e.meta, model, effort)
            raise WorkflowError(
                502, "AI_TRUNCATED", str(e), build_ai_run(total, prompt_version, "failed")
            ) from e
        except LLMUpstreamError as e:
            total = _merge(total, e.meta, model, effort)
            raise WorkflowError(
                503 if (e.status_code or 503) >= 500 or e.status_code in (None, 429) else 502,
                "AI_UPSTREAM_ERROR",
                str(e),
                build_ai_run(total, prompt_version, "failed"),
            ) from e
        except LLMError as e:  # defensive: any other LLM-layer failure
            total = _merge(total, e.meta, model, effort)
            raise WorkflowError(502, "AI_ERROR", str(e), build_ai_run(total, prompt_version, "failed")) from e

        prompt = (
            f"{user}\n\n<validation_feedback>\nYour previous response was rejected:\n- "
            + "\n- ".join(issues)
            + "\nRespond again with a corrected answer.\n</validation_feedback>"
        )

    assert total is not None
    raise WorkflowError(
        422,
        "AI_VALIDATION_FAILED",
        "Model output failed validation after retry: " + "; ".join(issues),
        build_ai_run(total, prompt_version, "validation_failed"),
    )
