"""Anthropic implementation of LLMClient: structured outputs, usage capture, refusal handling."""

import json
import time

import anthropic
from pydantic import ValidationError

from app.llm.base import (
    LLMMeta,
    LLMOutputInvalid,
    LLMRefusal,
    LLMResult,
    LLMTruncated,
    LLMUpstreamError,
    T,
    Usage,
)

FALLBACK_BETA = "server-side-fallback-2026-07-01"


class AnthropicLLMClient:
    def __init__(self, api_key: str | None, *, use_fallback: bool = True, timeout: float = 120.0) -> None:
        # api_key=None lets the SDK resolve credentials itself (env var or `ant auth login` profile).
        self._client = anthropic.AsyncAnthropic(api_key=api_key, timeout=timeout)
        self._use_fallback = use_fallback

    def build_request(
        self,
        *,
        model: str,
        effort: str,
        system: str,
        user: str,
        output_schema: type[T],
        max_tokens: int,
    ) -> dict:
        req: dict = {
            "model": model,
            "max_tokens": max_tokens,
            # cache_control on the stable system block: rules + case + plan are identical every turn.
            "system": [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            "messages": [{"role": "user", "content": user}],
            "output_config": {
                "effort": effort,
                "format": {
                    "type": "json_schema",
                    "schema": anthropic.transform_schema(output_schema),
                },
            },
        }
        if self._use_fallback:
            req["betas"] = [FALLBACK_BETA]
            req["fallbacks"] = "default"
        return req

    async def generate_structured(
        self,
        *,
        model: str,
        effort: str,
        system: str,
        user: str,
        output_schema: type[T],
        max_tokens: int,
    ) -> LLMResult[T]:
        req = self.build_request(
            model=model,
            effort=effort,
            system=system,
            user=user,
            output_schema=output_schema,
            max_tokens=max_tokens,
        )
        start = time.perf_counter()
        try:
            resp = await self._client.beta.messages.create(**req)
        except anthropic.APIStatusError as e:
            raise LLMUpstreamError(
                f"Anthropic API error {e.status_code}: {e.message}",
                LLMMeta(model=model, effort=effort, latency_ms=_ms(start)),
                e.status_code,
            ) from e
        except anthropic.APIConnectionError as e:  # includes timeouts
            raise LLMUpstreamError(
                f"Anthropic connection error: {e}",
                LLMMeta(model=model, effort=effort, latency_ms=_ms(start)),
            ) from e

        meta = _meta(resp, model, effort, _ms(start))
        if resp.stop_reason == "refusal":
            details = getattr(resp, "stop_details", None)
            category = getattr(details, "category", None)
            raise LLMRefusal(f"Model declined the request (category: {category or 'unspecified'})", meta)
        if resp.stop_reason == "max_tokens":
            raise LLMTruncated(f"Output truncated at max_tokens={max_tokens}", meta)

        text = next((b.text for b in resp.content if b.type == "text"), None)
        if text is None:
            raise LLMOutputInvalid("Response contained no text block", meta)
        try:
            return LLMResult(parsed=output_schema.model_validate_json(text), meta=meta)
        except (ValidationError, json.JSONDecodeError) as e:
            raise LLMOutputInvalid(f"Output did not match schema: {e}", meta) from e


def _ms(start: float) -> int:
    return int((time.perf_counter() - start) * 1000)


def _meta(resp, requested_model: str, effort: str, latency_ms: int) -> LLMMeta:
    u = resp.usage
    iterations = getattr(u, "iterations", None) or []
    fallback_used = any(getattr(b, "type", None) == "fallback" for b in resp.content) or any(
        getattr(i, "type", None) == "fallback_message" for i in iterations
    )
    return LLMMeta(
        model=getattr(resp, "model", None) or requested_model,  # the model that actually served it
        effort=effort,
        stop_reason=resp.stop_reason or "",
        usage=Usage(
            input_tokens=u.input_tokens or 0,
            output_tokens=u.output_tokens or 0,
            cache_read_tokens=getattr(u, "cache_read_input_tokens", 0) or 0,
            cache_creation_tokens=getattr(u, "cache_creation_input_tokens", 0) or 0,
        ),
        latency_ms=latency_ms,
        fallback_used=fallback_used,
    )
