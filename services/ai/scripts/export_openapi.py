"""Write the FastAPI OpenAPI schema to stdout (consumed by packages/contracts)."""

import json
import os

os.environ.setdefault("AI_SERVICE_TOKEN", "openapi-export-token")

from app.main import create_app  # noqa: E402

print(json.dumps(create_app().openapi(), indent=2, sort_keys=True))
