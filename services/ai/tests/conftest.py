import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app

TOKEN = "test-token-0123456789"


@pytest.fixture
def client():
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, llm_provider="fake")
    return TestClient(app)
