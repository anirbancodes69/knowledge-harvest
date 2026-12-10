import pytest

from app.config import Settings
from app.llm.base import LLMMeta, LLMOutputInvalid, LLMRefusal, LLMUpstreamError, Usage
from app.llm.fake import FakeLLMClient
from app.schemas.common import CaseContext, ExpertContext, TranscriptTurn
from app.schemas.interview import (
    InterviewPlanLLM,
    NextQuestionLLM,
    NextQuestionRequest,
    PlannedQuestion,
    PlanRequest,
    Question,
    Topic,
    TopicCoverage,
)
from app.workflows import interview
from app.workflows.common import WorkflowError
from tests.conftest import TOKEN

SETTINGS = Settings(ai_service_token=TOKEN, llm_provider="fake")
CASE = CaseContext(title="Kafka lag", domain="Messaging", objective="Capture lag triage")
TOPICS = [Topic(topic_id=f"t{i}", title=f"Topic {i}", goal=f"Goal {i}") for i in range(1, 5)]


def good_plan(**over) -> InterviewPlanLLM:
    base = dict(
        topics=TOPICS,
        opening_question=PlannedQuestion(
            text="Tell me about the last lag incident?", topic_id="t1", intent="orient"
        ),
    )
    return InterviewPlanLLM(**{**base, **over})


def nq(text="Why that threshold?", topic="t1", cov=None, wrap=False, rationale="Probe the rule of thumb"):
    cov = cov or {"t1": "partial", "t2": "not_started", "t3": "not_started", "t4": "not_started"}
    return NextQuestionLLM(
        question=Question(text=text, topic_id=topic, intent="why", rationale=rationale),
        coverage=[TopicCoverage(topic_id=k, status=v) for k, v in cov.items()],
        suggest_wrap_up=wrap,
    )


def req(prev_cov=None, extra_turns=()):
    turns = [
        TranscriptTurn(seq=1, speaker="interviewer", content="Tell me about the last lag incident?"),
        TranscriptTurn(seq=2, speaker="expert", content="Lag hit 50k, I restarted the consumer."),
        *extra_turns,
    ]
    return NextQuestionRequest(case=CASE, plan=TOPICS, coverage=prev_cov or {}, transcript=turns)


# ---------------------------------------------------------------- plan
async def test_plan_happy_path_records_run():
    llm = FakeLLMClient([good_plan()])
    res = await interview.plan_interview(
        llm, SETTINGS, PlanRequest(case=CASE, expert=ExpertContext(name="E"))
    )
    assert len(res.topics) == 4 and res.ai_run.prompt_version == "interview_plan@1"
    assert res.ai_run.status == "succeeded" and res.ai_run.llm_calls == 1
    assert res.ai_run.effort == "medium"  # planning effort, not interview effort
    assert res.ai_run.cost_usd is not None


async def test_plan_retries_once_with_feedback_and_sums_usage():
    bad = good_plan(topics=TOPICS[:2])  # too few topics
    llm = FakeLLMClient([bad, good_plan()])
    res = await interview.plan_interview(
        llm, SETTINGS, PlanRequest(case=CASE, expert=ExpertContext(name="E"))
    )
    assert res.ai_run.llm_calls == 2
    assert "validation_feedback" in llm.calls[1]["user"] and "4-8 topics" in llm.calls[1]["user"]
    assert "validation_feedback" not in llm.calls[0]["user"]


async def test_plan_fails_after_retry_with_billed_run():
    llm = FakeLLMClient([good_plan(topics=TOPICS[:1]), good_plan(topics=TOPICS[:1])])
    with pytest.raises(WorkflowError) as e:
        await interview.plan_interview(llm, SETTINGS, PlanRequest(case=CASE, expert=ExpertContext(name="E")))
    assert e.value.code == "AI_VALIDATION_FAILED" and e.value.status == 422
    assert e.value.ai_run.status == "validation_failed" and e.value.ai_run.llm_calls == 2


def test_plan_validator_rules():
    dup = [TOPICS[0], TOPICS[0], TOPICS[2], TOPICS[3]]
    assert any("unique" in i for i in interview.validate_plan(good_plan(topics=dup)))
    badq = PlannedQuestion(text="a? b? c?", topic_id="t9", intent="orient")
    issues = interview.validate_plan(good_plan(opening_question=badq))
    assert any("not one of" in i for i in issues) and any("ONE question" in i for i in issues)


# ---------------------------------------------------------------- next question
async def test_next_question_happy_path():
    llm = FakeLLMClient([nq()])
    res = await interview.next_question(llm, SETTINGS, req())
    assert res.question.text == "Why that threshold?"
    assert res.coverage == {"t1": "partial", "t2": "not_started", "t3": "not_started", "t4": "not_started"}
    assert res.ai_run.effort == "low" and res.ai_run.prompt_version == "next_question@1"


async def test_prompt_layout_is_cache_friendly_and_delimited():
    llm = FakeLLMClient([nq()])
    await interview.next_question(llm, SETTINGS, req())
    call = llm.calls[0]
    assert "<case>" in call["system"] and "<plan>" in call["system"]  # stable prefix
    assert "<transcript>" in call["user"] and "<coverage>" in call["user"]  # volatile suffix
    assert "[2] EXPERT: Lag hit 50k" in call["user"]


async def test_coverage_never_moves_backwards():
    prev = {"t1": "covered", "t2": "partial"}
    regress = nq(cov={"t1": "partial", "t2": "not_started", "t3": "partial", "t4": "not_started"})
    res = await interview.next_question(FakeLLMClient([regress]), SETTINGS, req(prev_cov=prev))
    assert res.coverage == {"t1": "covered", "t2": "partial", "t3": "partial", "t4": "not_started"}


async def test_unknown_topic_and_incomplete_coverage_trigger_retry():
    bad = nq(topic="t9", cov={"t1": "partial"})
    llm = FakeLLMClient([bad, nq()])
    res = await interview.next_question(llm, SETTINGS, req())
    assert res.ai_run.llm_calls == 2
    assert "not in the plan" in llm.calls[1]["user"] and "exactly once" in llm.calls[1]["user"]


async def test_repeated_question_is_rejected():
    dup = nq(text="Tell me about the last lag incident?")
    llm = FakeLLMClient([dup, nq()])
    res = await interview.next_question(llm, SETTINGS, req())
    assert res.ai_run.llm_calls == 2 and "already asked" in llm.calls[1]["user"]


async def test_multi_question_is_rejected():
    llm = FakeLLMClient([nq(text="Why? How? When?"), nq()])
    res = await interview.next_question(llm, SETTINGS, req())
    assert res.ai_run.llm_calls == 2


# ---------------------------------------------------------------- error mapping
async def test_refusal_maps_to_409_with_run_cost():
    meta = LLMMeta(
        model="claude-opus-5-5", effort="low", stop_reason="refusal", usage=Usage(100, 0), latency_ms=50
    )
    with pytest.raises(WorkflowError) as e:
        await interview.next_question(FakeLLMClient([LLMRefusal("declined", meta)]), SETTINGS, req())
    assert (e.value.status, e.value.code) == (409, "AI_REFUSED")
    assert e.value.ai_run.status == "refused" and e.value.ai_run.input_tokens == 100


async def test_upstream_error_maps_to_503():
    with pytest.raises(WorkflowError) as e:
        await interview.next_question(FakeLLMClient([LLMUpstreamError("boom", None, 529)]), SETTINGS, req())
    assert (e.value.status, e.value.code) == (503, "AI_UPSTREAM_ERROR") and e.value.ai_run.status == "failed"


async def test_unparseable_output_gets_one_retry():
    llm = FakeLLMClient([LLMOutputInvalid("not json"), nq()])
    res = await interview.next_question(llm, SETTINGS, req())
    assert res.ai_run.llm_calls == 2
