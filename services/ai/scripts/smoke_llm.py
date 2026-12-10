"""Real-API smoke test for the interview workflows. SPENDS REAL MONEY (a few cents).

Run once after setting credentials, to verify the request shape against the live API:
    cd services/ai && LLM_PROVIDER=anthropic AI_SERVICE_TOKEN=smoke-token-0123456789 \
        ANTHROPIC_API_KEY=... PYTHONPATH=. uv run python scripts/smoke_llm.py
(Leave ANTHROPIC_API_KEY unset to use an `ant auth login` profile.)
"""

import asyncio
import json

from app.config import Settings
from app.deps import get_llm
from app.schemas.common import CaseContext, ExpertContext, TranscriptTurn
from app.schemas.interview import NextQuestionRequest, PlanRequest
from app.workflows import interview


async def main() -> None:
    settings = Settings()  # type: ignore[call-arg]
    assert settings.llm_provider == "anthropic", "set LLM_PROVIDER=anthropic"
    llm = get_llm(settings)
    case = CaseContext(
        title="Kafka consumer lag and rebalance loops",
        domain="Order processing platform",
        objective="Capture how L2 support diagnoses and resolves consumer lag, rebalance storms and poison messages.",
    )

    plan = await interview.plan_interview(
        llm, settings, PlanRequest(case=case, expert=ExpertContext(name="Sam"))
    )
    print("PLAN:", json.dumps([t.model_dump() for t in plan.topics], indent=1))
    print("OPENING:", plan.opening_question.text)
    print("RUN:", plan.ai_run.model_dump_json(), "\n")

    transcript = [
        TranscriptTurn(seq=1, speaker="interviewer", content=plan.opening_question.text),
        TranscriptTurn(
            seq=2,
            speaker="expert",
            content="Last week lag on the orders topic jumped past 50k. I checked the consumer group first, "
            "saw it was rebalancing every couple of minutes, and bounced the slow pod.",
        ),
    ]
    nq = await interview.next_question(
        llm, settings, NextQuestionRequest(case=case, plan=plan.topics, transcript=transcript)
    )
    print("NEXT:", nq.question.model_dump_json(indent=1))
    print("COVERAGE:", nq.coverage, "WRAP-UP:", nq.suggest_wrap_up)
    print("RUN:", nq.ai_run.model_dump_json())


asyncio.run(main())
