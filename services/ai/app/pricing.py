"""Token price table (USD per million tokens) used to ESTIMATE cost per call.

These are estimates for budgeting and model comparison, not invoices. Verify against Anthropic's
pricing page before relying on them. Cache writes assume the default 5-minute TTL (1.25x input).
Haiku 5.5 rates apply to prompts up to 100K tokens. Unknown models yield cost = None.
"""

from dataclasses import dataclass

from app.llm.base import Usage


@dataclass(frozen=True)
class Price:
    input: float
    output: float
    cache_read: float
    cache_write: float


PRICES: dict[str, Price] = {
    "claude-opus-5-5": Price(4.00, 20.00, 0.20, 5.00),
    "claude-opus-5": Price(5.00, 25.00, 0.50, 6.25),
    "claude-opus-4-8": Price(5.00, 25.00, 0.50, 6.25),
    "claude-sonnet-5-5": Price(2.00, 10.00, 0.10, 2.50),
    "claude-haiku-5-5": Price(0.10, 0.50, 0.01, 0.125),
}


def estimate_cost_usd(model: str, usage: Usage) -> float | None:
    p = PRICES.get(model)
    if p is None:
        return None
    total = (
        usage.input_tokens * p.input
        + usage.output_tokens * p.output
        + usage.cache_read_tokens * p.cache_read
        + usage.cache_creation_tokens * p.cache_write
    )
    return round(total / 1_000_000, 6)
