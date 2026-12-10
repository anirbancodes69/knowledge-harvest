"""AnthropicLLMClient against a stubbed SDK. No network, no credentials."""

from types import SimpleNamespace as NS

import anthropic
import httpx2 as httpx
import pytest
from pydantic import BaseModel

from app.llm.anthropic_client import FALLBACK_BETA, AnthropicLLMClient
from app.llm.base import LLMOutputInvalid, LLMRefusal, LLMTruncated, LLMUpstreamError


class Out(BaseModel):
    answer: str
    n: int


def response(
    text='{"answer": "hi", "n": 3}', stop="end_turn", model="claude-opus-5-5", content=None, iterations=None
):
    return NS(
        content=content if content is not None else [NS(type="text", text=text)],
        stop_reason=stop,
        stop_details=NS(category="cyber") if stop == "refusal" else None,
        model=model,
        usage=NS(
            input_tokens=100,
            output_tokens=20,
            cache_read_input_tokens=300,
            cache_creation_input_tokens=50,
            iterations=iterations,
        ),
    )


def make(resp_or_exc, fallback=True):
    c = AnthropicLLMClient("test-key", use_fallback=fallback)
    calls = []

    async def create(**kw):
        calls.append(kw)
        if isinstance(resp_or_exc, Exception):
            raise resp_or_exc
        return resp_or_exc

    c._client = NS(beta=NS(messages=NS(create=create)))
    return c, calls


async def gen(c):
    return await c.generate_structured(
        model="claude-opus-5-5", effort="low", system="SYS", user="USR", output_schema=Out, max_tokens=500
    )


async def test_request_shape():
    c, calls = make(response())
    await gen(c)
    r = calls[0]
    assert r["model"] == "claude-opus-5-5" and r["max_tokens"] == 500
    assert r["system"] == [{"type": "text", "text": "SYS", "cache_control": {"type": "ephemeral"}}]
    assert r["messages"] == [{"role": "user", "content": "USR"}]
    assert r["output_config"]["effort"] == "low"
    fmt = r["output_config"]["format"]
    assert fmt["type"] == "json_schema" and fmt["schema"]["additionalProperties"] is False
    assert set(fmt["schema"]["required"]) == {"answer", "n"}
    assert r["betas"] == [FALLBACK_BETA] and r["fallbacks"] == "default"
    assert "thinking" not in r and "temperature" not in r  # thinking default; sampling params are rejected


async def test_fallback_can_be_disabled():
    c, calls = make(response(), fallback=False)
    await gen(c)
    assert "betas" not in calls[0] and "fallbacks" not in calls[0]


async def test_parses_output_and_maps_usage():
    res = await gen(make(response())[0])
    assert res.parsed == Out(answer="hi", n=3)
    u = res.meta.usage
    assert (u.input_tokens, u.output_tokens, u.cache_read_tokens, u.cache_creation_tokens) == (
        100,
        20,
        300,
        50,
    )
    assert res.meta.model == "claude-opus-5-5" and not res.meta.fallback_used and res.meta.latency_ms >= 0


async def test_detects_fallback_and_reports_serving_model():
    r = response(
        model="claude-opus-4-8", content=[NS(type="fallback"), NS(type="text", text='{"answer":"a","n":1}')]
    )
    res = await gen(make(r)[0])
    assert res.meta.fallback_used and res.meta.model == "claude-opus-4-8"
    r2 = response(iterations=[NS(type="fallback_message")])
    assert (await gen(make(r2)[0])).meta.fallback_used


async def test_refusal_carries_billed_usage():
    with pytest.raises(LLMRefusal) as e:
        await gen(make(response(stop="refusal", text=""))[0])
    assert "cyber" in str(e.value) and e.value.meta.usage.input_tokens == 100


async def test_truncation():
    with pytest.raises(LLMTruncated):
        await gen(make(response(stop="max_tokens", text='{"answer": "cut'))[0])


@pytest.mark.parametrize("text", ["not json", '{"answer": "x"}', '{"answer": 1, "n": "z"}'])
async def test_invalid_output(text):
    with pytest.raises(LLMOutputInvalid) as e:
        await gen(make(response(text=text))[0])
    assert e.value.meta is not None  # tokens were spent, so the cost is still recorded


async def test_missing_text_block():
    with pytest.raises(LLMOutputInvalid):
        await gen(make(response(content=[NS(type="thinking")]))[0])


async def test_upstream_errors_are_wrapped():
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    status = anthropic.APIStatusError("overloaded", response=httpx.Response(529, request=req), body=None)
    with pytest.raises(LLMUpstreamError) as e:
        await gen(make(status)[0])
    assert e.value.status_code == 529
    with pytest.raises(LLMUpstreamError) as e2:
        await gen(make(anthropic.APIConnectionError(request=req))[0])
    assert e2.value.status_code is None
