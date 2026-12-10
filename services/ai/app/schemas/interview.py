from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import AiRun, CaseContext, ExpertContext, TranscriptTurn

Intent = Literal[
    "orient",
    "clarify",
    "deepen",
    "example",
    "edge_case",
    "why",
    "warning_signs",
    "confirm",
    "transition",
]
CoverageStatus = Literal["not_started", "partial", "covered"]


class Topic(BaseModel):
    topic_id: str
    title: str
    goal: str


class PlannedQuestion(BaseModel):
    text: str
    topic_id: str
    intent: Intent


# ---- LLM output schemas (kept flat: structured outputs need closed objects, no free-form dicts) ----
class InterviewPlanLLM(BaseModel):
    topics: list[Topic]
    opening_question: PlannedQuestion


class TopicCoverage(BaseModel):
    topic_id: str
    status: CoverageStatus


class Question(BaseModel):
    text: str
    topic_id: str
    intent: Intent
    rationale: str


class NextQuestionLLM(BaseModel):
    question: Question
    coverage: list[TopicCoverage]
    suggest_wrap_up: bool


# ---- HTTP request/response models ----
class PlanRequest(BaseModel):
    case: CaseContext
    expert: ExpertContext


class PlanResponse(InterviewPlanLLM):
    ai_run: AiRun


class NextQuestionRequest(BaseModel):
    case: CaseContext
    plan: list[Topic]
    coverage: dict[str, CoverageStatus] = Field(default_factory=dict)
    transcript: list[TranscriptTurn]


class NextQuestionResponse(BaseModel):
    question: Question
    coverage: dict[str, CoverageStatus]
    suggest_wrap_up: bool
    ai_run: AiRun
