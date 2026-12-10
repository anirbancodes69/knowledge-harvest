import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.deps import get_llm
from app.llm.base import LLMMeta, LLMRefusal, Usage
from app.llm.fake import FakeLLMClient
from app.main import create_app
from app.pricing import estimate_cost_usd
from tests.conftest import TOKEN

H = {"Authorization": f"Bearer {TOKEN}"}
CASE = {"title": "Kafka lag", "domain": "Messaging", "objective": "Capture lag triage"}
PLAN = [{"topic_id": f"t{i}", "title": f"T{i}", "goal": f"G{i}"} for i in range(1, 6)]


def test_cost_estimate_uses_each_token_class():
    # 1M of each class on opus-5-5: 4 + 20 + 0.20 + 5
    u = Usage(1_000_000, 1_000_000, 1_000_000, 1_000_000)
    assert estimate_cost_usd("claude-opus-5-5", u) == pytest.approx(29.20)
    assert estimate_cost_usd("claude-haiku-5-5", Usage(1_000_000, 0)) == pytest.approx(0.10)


def test_unknown_model_has_no_cost():
    assert estimate_cost_usd("some-future-model", Usage(10, 10)) is None


@pytest.fixture
def api():
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, llm_provider="fake")
    return app


def test_interview_endpoints_require_token(api):
    c = TestClient(api)
    assert c.post("/v1/interview/plan", json={}).status_code == 401
    assert c.post("/v1/interview/next-question", json={}).status_code == 401


def test_demo_mode_runs_a_full_exchange_without_a_key(api):
    c = TestClient(api)  # default get_llm -> DemoLLMClient for provider=fake
    plan = c.post("/v1/interview/plan", headers=H, json={"case": CASE, "expert": {"name": "E"}})
    assert plan.status_code == 200, plan.text
    body = plan.json()
    assert len(body["topics"]) == 5 and body["ai_run"]["status"] == "succeeded"
    transcript = [
        {"seq": 1, "speaker": "interviewer", "content": body["opening_question"]["text"]},
        {"seq": 2, "speaker": "expert", "content": "I check consumer lag first."},
    ]
    r = c.post(
        "/v1/interview/next-question",
        headers=H,
        json={"case": CASE, "plan": body["topics"], "transcript": transcript},
    )
    assert r.status_code == 200, r.text
    assert set(r.json()["coverage"]) == {"t1", "t2", "t3", "t4", "t5"}


def test_next_question_input_guards(api):
    c = TestClient(api)
    base = {"case": CASE, "plan": PLAN}
    last_is_interviewer = [{"seq": 1, "speaker": "interviewer", "content": "Q?"}]
    assert (
        c.post(
            "/v1/interview/next-question", headers=H, json={**base, "transcript": last_is_interviewer}
        ).status_code
        == 422
    )
    assert (
        c.post("/v1/interview/next-question", headers=H, json={**base, "transcript": []}).status_code == 422
    )
    expert = [{"seq": 1, "speaker": "expert", "content": "x"}]
    assert (
        c.post(
            "/v1/interview/next-question", headers=H, json={"case": CASE, "plan": [], "transcript": expert}
        ).status_code
        == 422
    )


def test_workflow_errors_return_code_and_billed_run(api):
    meta = LLMMeta(model="claude-opus-5-5", effort="medium", stop_reason="refusal", usage=Usage(50, 0))
    api.dependency_overrides[get_llm] = lambda: FakeLLMClient([LLMRefusal("declined", meta)])
    r = TestClient(api).post("/v1/interview/plan", headers=H, json={"case": CASE, "expert": {"name": "E"}})
    assert r.status_code == 409
    assert r.json()["code"] == "AI_REFUSED"
    assert r.json()["ai_run"]["status"] == "refused" and r.json()["ai_run"]["input_tokens"] == 50
