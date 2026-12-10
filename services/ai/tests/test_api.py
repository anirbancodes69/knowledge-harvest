import pytest
from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.llm.fake import FakeLLMClient
from tests.conftest import TOKEN


def test_health_is_open(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_status_requires_token(client):
    assert client.get("/v1/status").status_code == 401
    assert client.get("/v1/status", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_status_with_token(client):
    r = client.get("/v1/status", headers={"Authorization": f"Bearer {TOKEN}"})
    assert r.status_code == 200
    body = r.json()
    assert body["llm_provider"] == "fake"
    assert body["workflows"]["interview"] == {"model": "claude-opus-5-5", "effort": "low"}


def test_anthropic_provider_requires_key():
    with pytest.raises(ValidationError):
        Settings(ai_service_token=TOKEN, llm_provider="anthropic")


def test_short_service_token_rejected():
    with pytest.raises(ValidationError):
        Settings(ai_service_token="short")


class Out(BaseModel):
    x: int


async def test_fake_llm_returns_queued_response():
    fake = FakeLLMClient([Out(x=7)])
    res = await fake.generate_structured(
        model="m", effort="low", system="s", user="u", output_schema=Out, max_tokens=10
    )
    assert res.parsed.x == 7 and fake.calls[0]["model"] == "m"
