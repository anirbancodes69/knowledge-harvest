from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.auth import require_service_token
from app.config import Settings, get_settings
from app.routers import interview as interview_router
from app.workflows.common import WorkflowError


class Health(BaseModel):
    status: str = "ok"


class WorkflowConfig(BaseModel):
    model: str
    effort: str


class ServiceStatus(BaseModel):
    status: str
    llm_provider: str
    embedding_model: str
    workflows: dict[str, WorkflowConfig]


def create_app() -> FastAPI:
    app = FastAPI(title="Knowledge Harvest AI Service", version="0.1.0")

    app.include_router(interview_router.router)

    @app.exception_handler(WorkflowError)
    async def workflow_error(_: Request, e: WorkflowError) -> JSONResponse:
        # Failed calls still cost money, so the run record travels with the error.
        return JSONResponse(
            status_code=e.status,
            content={"detail": e.detail, "code": e.code, "ai_run": e.ai_run.model_dump()},
        )

    @app.get("/health", response_model=Health, tags=["ops"])
    def health() -> Health:
        """Unauthenticated liveness probe for Docker health checks. Reveals nothing."""
        return Health()

    @app.get(
        "/v1/status",
        response_model=ServiceStatus,
        dependencies=[Depends(require_service_token)],
        tags=["ops"],
    )
    def status(settings: Settings = Depends(get_settings)) -> ServiceStatus:
        """Authenticated readiness/config view used by the api's ai-client."""
        return ServiceStatus(
            status="ok",
            llm_provider=settings.llm_provider,
            embedding_model=settings.embedding_model,
            workflows={
                "interview": WorkflowConfig(
                    model=settings.ai_model_interview, effort=settings.ai_effort_interview
                ),
                "extraction": WorkflowConfig(
                    model=settings.ai_model_extraction, effort=settings.ai_effort_extraction
                ),
                "generation": WorkflowConfig(
                    model=settings.ai_model_generation, effort=settings.ai_effort_generation
                ),
                "assistant": WorkflowConfig(
                    model=settings.ai_model_assistant, effort=settings.ai_effort_assistant
                ),
            },
        )

    return app


app = create_app()
