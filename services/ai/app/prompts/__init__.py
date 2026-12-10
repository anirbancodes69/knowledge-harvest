"""Versioned prompt files: <name>@<n>.md. The stem (e.g. 'next_question@1') is recorded on every ai_run."""

from functools import cache
from pathlib import Path

_DIR = Path(__file__).parent


@cache
def load_prompt(version: str) -> str:
    return (_DIR / f"{version}.md").read_text(encoding="utf-8").strip()
