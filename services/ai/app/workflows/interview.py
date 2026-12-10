"""W1 interview planning and W2 context-aware next question."""

import json
import re

from app.config import Settings
from app.llm.base import LLMClient
from app.prompts import load_prompt
from app.schemas.common import CaseContext, TranscriptTurn
from app.schemas.interview import (
    CoverageStatus,
    InterviewPlanLLM,
    NextQuestionLLM,
    NextQuestionRequest,
    NextQuestionResponse,
    PlanRequest,
    PlanResponse,
    Topic,
)
from app.workflows.common import structured_call

PLAN_PROMPT = "interview_plan@1"
NEXT_PROMPT = "next_question@1"

_RANK: dict[CoverageStatus, int] = {"not_started": 0, "partial": 1, "covered": 2}
MAX_QUESTION_MARKS = 2


def _case_block(case: CaseContext) -> str:
    # sort_keys + no volatile fields: this block sits in the cached prefix, so it must be byte-stable.
    return (
        "<case>\n" + json.dumps(case.model_dump(), sort_keys=True, ensure_ascii=False, indent=2) + "\n</case>"
    )


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _question_issues(text: str) -> list[str]:
    out = []
    if not text.strip():
        out.append("question text is empty")
    if text.count("?") > MAX_QUESTION_MARKS:
        out.append("ask ONE question (at most two short sentences), not several")
    return out


# ------------------------------------------------------------------ W1
def validate_plan(plan: InterviewPlanLLM) -> list[str]:
    issues = []
    ids = [t.topic_id for t in plan.topics]
    if not 4 <= len(plan.topics) <= 8:
        issues.append(f"expected 4-8 topics, got {len(plan.topics)}")
    if len(set(ids)) != len(ids):
        issues.append("topic_id values must be unique")
    for t in plan.topics:
        if not (t.topic_id.strip() and t.title.strip() and t.goal.strip()):
            issues.append(f"topic {t.topic_id!r} has an empty id, title or goal")
    if plan.opening_question.topic_id not in ids:
        issues.append(f"opening_question.topic_id {plan.opening_question.topic_id!r} is not one of {ids}")
    issues += _question_issues(plan.opening_question.text)
    return issues


async def plan_interview(llm: LLMClient, settings: Settings, req: PlanRequest) -> PlanResponse:
    expert = (
        "<expert>\n" + json.dumps(req.expert.model_dump(), sort_keys=True, ensure_ascii=False) + "\n</expert>"
    )
    result = await structured_call(
        llm,
        prompt_version=PLAN_PROMPT,
        model=settings.ai_model_interview,
        effort=settings.ai_effort_planning,
        system=load_prompt(PLAN_PROMPT),
        user=f"{_case_block(req.case)}\n{expert}\n\nCreate the interview plan.",
        schema=InterviewPlanLLM,
        max_tokens=8000,
        validate=validate_plan,
    )
    return PlanResponse(**result.parsed.model_dump(), ai_run=result.ai_run)


# ------------------------------------------------------------------ W2
def render_transcript(turns: list[TranscriptTurn]) -> str:
    # Append-only rendering keeps earlier turns byte-identical between calls (cache friendly).
    lines = [f"[{t.seq}] {t.speaker.upper()}: {t.content}" for t in turns]
    return "<transcript>\n" + "\n".join(lines) + "\n</transcript>"


def merge_coverage(
    plan: list[Topic], previous: dict[str, CoverageStatus], proposed: dict[str, CoverageStatus]
) -> dict[str, CoverageStatus]:
    """Coverage never moves backwards: take the higher of previous and proposed for each topic."""
    out: dict[str, CoverageStatus] = {}
    for t in plan:
        prev = previous.get(t.topic_id, "not_started")
        new = proposed.get(t.topic_id, prev)
        out[t.topic_id] = new if _RANK[new] >= _RANK[prev] else prev
    return out


def validate_next(req: NextQuestionRequest):
    plan_ids = {t.topic_id for t in req.plan}
    asked = {_norm(t.content) for t in req.transcript if t.speaker == "interviewer"}

    def _validate(out: NextQuestionLLM) -> list[str]:
        issues = _question_issues(out.question.text)
        if out.question.topic_id not in plan_ids:
            issues.append(
                f"question.topic_id {out.question.topic_id!r} is not in the plan {sorted(plan_ids)}"
            )
        if not out.question.rationale.strip():
            issues.append("rationale is empty")
        if _norm(out.question.text) in asked:
            issues.append("this question was already asked; ask something new")
        cov_ids = [c.topic_id for c in out.coverage]
        if set(cov_ids) != plan_ids or len(cov_ids) != len(plan_ids):
            issues.append(f"coverage must list each plan topic exactly once: {sorted(plan_ids)}")
        return issues

    return _validate


async def next_question(llm: LLMClient, settings: Settings, req: NextQuestionRequest) -> NextQuestionResponse:
    system = (
        f"{load_prompt(NEXT_PROMPT)}\n\n{_case_block(req.case)}\n<plan>\n"
        + json.dumps([t.model_dump() for t in req.plan], sort_keys=True, ensure_ascii=False, indent=2)
        + "\n</plan>"
    )
    previous = {t.topic_id: req.coverage.get(t.topic_id, "not_started") for t in req.plan}
    coverage_json = json.dumps(previous, sort_keys=True)
    user = (
        f"{render_transcript(req.transcript)}\n<coverage>\n{coverage_json}\n</coverage>\n\n"
        "Decide the next question and update coverage."
    )
    result = await structured_call(
        llm,
        prompt_version=NEXT_PROMPT,
        model=settings.ai_model_interview,
        effort=settings.ai_effort_interview,
        system=system,
        user=user,
        schema=NextQuestionLLM,
        max_tokens=4000,
        validate=validate_next(req),
    )
    proposed = {c.topic_id: c.status for c in result.parsed.coverage}
    return NextQuestionResponse(
        question=result.parsed.question,
        coverage=merge_coverage(req.plan, previous, proposed),
        suggest_wrap_up=result.parsed.suggest_wrap_up,
        ai_run=result.ai_run,
    )
