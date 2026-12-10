from fastapi import APIRouter, Depends, HTTPException

from app.auth import require_service_token
from app.config import Settings, get_settings
from app.deps import get_llm
from app.llm.base import LLMClient
from app.schemas.interview import (
    NextQuestionRequest,
    NextQuestionResponse,
    PlanRequest,
    PlanResponse,
)
from app.workflows import interview

router = APIRouter(prefix="/v1/interview", tags=["interview"], dependencies=[Depends(require_service_token)])


@router.post("/plan", response_model=PlanResponse)
async def plan(
    req: PlanRequest, llm: LLMClient = Depends(get_llm), settings: Settings = Depends(get_settings)
):
    return await interview.plan_interview(llm, settings, req)


@router.post("/next-question", response_model=NextQuestionResponse)
async def next_question(
    req: NextQuestionRequest,
    llm: LLMClient = Depends(get_llm),
    settings: Settings = Depends(get_settings),
):
    if not req.plan:
        raise HTTPException(422, "plan must contain at least one topic")
    if not req.transcript or req.transcript[-1].speaker != "expert":
        raise HTTPException(422, "transcript must be non-empty and end with an expert turn")
    return await interview.next_question(llm, settings, req)
