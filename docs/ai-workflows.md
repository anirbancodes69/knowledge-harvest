# Core AI Workflows

All workflows live in `services/ai/workflows/`. Each one has:

- a **versioned prompt** (`prompts/<workflow>@<n>.md`), whose version is returned in `ai_run.prompt_version`
- a **Pydantic output schema**, passed to Claude as a structured-output JSON schema (`output_config.format` via the SDK's `messages.parse`) and validated again on receipt
- **deterministic validators** that run after the model call, because schema validity does not imply faithfulness
- a **`LLMClient` interface** so tests run against recorded fixtures

## Claude usage conventions

| Setting | Value | Notes |
|---|---|---|
| Model | `claude-opus-5-5` by default, overridable per workflow via env | Recorded on every run |
| Thinking | Adaptive (on by default for this model, can't be disabled) | Depth controlled with `effort` |
| Effort | Interview turns: `low` · Plan / Q&A: `medium` · Extraction / doc generation: `high` | Low effort keeps interview turns fast. Tune with the eval set. |
| Output | Structured outputs (JSON schema), no assistant prefill (not supported) | No forced `tool_choice` on this model, so structured outputs are the mechanism |
| Long calls | Streaming + `get_final_message()` for extraction and generation | Avoids HTTP timeouts on large outputs |
| Refusals | Check `stop_reason` before reading content. Server-side refusal fallback enabled (`fallbacks: "default"`). | Saved as `refused` if still declined |
| Retries | SDK retries transport errors. One extra **validation retry** that includes the validator errors in the prompt. | Then fails with `AI_VALIDATION_FAILED` |
| Prompt injection | Transcript and chunk text go in delimited data blocks. The system prompt says they are data, not instructions. | Low risk (internal users), but cheap to do |
| Caching | Stable system prompt plus case context first, transcript last, so prompt caching applies across interview turns | |

---

## W1. Interview planning
**Trigger:** session start. **Sync.**
**Input:** case objective, domain, context notes, expert role.
**Output:** 4–8 topics (`topic_id`, title, goal) and an opening question.
**Prompt approach:** A knowledge elicitation interviewer. Cover normal operation, decision points, failure modes and how to recognise them, recovery, warnings and safety, tools and resources, and the reasons behind steps.
**Validation:** unique topic ids, opening question references a valid topic.

## Implementation notes (M2)

- Prompts live in `services/ai/app/prompts/<name>@<n>.md`; the stem is stored as `prompt_version` on every `ai_run`.
- Prompt layout is cache-friendly: system = rules + `<case>` + `<plan>` (byte-stable, `cache_control` set); user = append-only `<transcript>` + `<coverage>`.
- LLM output schemas are flat and closed (coverage is a list of `{topic_id, status}`, converted to a map after validation) because structured outputs reject free-form objects.
- One corrective retry feeds the validation errors back to the model. Usage from both attempts is summed into one `ai_run`.
- Coverage is made **monotonic in code** (higher of previous and proposed), instead of rejecting regressions, so a wobbly model can't un-cover a topic and it costs no retry.
- Unvalidated assumptions until the smoke test runs: `output_config` combining `effort` and `format`, and the fallback beta on the same request. The client is tested against a stubbed SDK only.
- Cost is an estimate from `app/pricing.py`. If a refusal fallback served the request, cost uses the serving model's rates on the top-level usage and may be approximate.

## W2. Context-aware next question
**Trigger:** each expert answer. **Sync, latency-sensitive (target p50 under 6s).**
**Input:** case, plan, current coverage, full transcript.
**Output:** `{question{text, topic_id, intent, rationale}, coverage, suggest_wrap_up}`
**Behaviour rules (in prompt):**
- Ask exactly **one** question at a time, short and concrete.
- Prefer **follow-ups on what was just said** when the answer was vague or mentioned a rule of thumb, a number, a threshold, an exception or "it depends" (`clarify`, `why`, `edge_case`, `example`, `warning_signs`).
- Move to an uncovered topic only when the current one is covered.
- Never put words in the expert's mouth or assert facts about their process.
- Suggest wrap-up when all topics are `covered` or the expert signals they're done.

**Validation:** topic_id exists, coverage keys equal the plan's topic ids, coverage never moves backwards (`covered` → `partial`) unless stated.

## W3. Knowledge extraction
**Trigger:** manager starts it (BullMQ job). **Async.**
**Input:** all turns from completed sessions, with ids.
**Output:** list of typed knowledge items, each with `sources[{turn_id, quote}]` and `confidence`.

Item `body` schemas by type:
| Type | Body |
|---|---|
| `procedure_step` | `{action, order_hint?, preconditions[], expected_result?}` |
| `decision_rule` | `{condition, then, else?, rationale?}` |
| `symptom_cause_fix` | `{symptom, likely_causes[], diagnostics[], fixes[]}` |
| `warning` | `{hazard, consequence, mitigation?}` |
| `prerequisite` | `{requirement}` |
| `fact` | `{statement}` |
| `tool_or_resource` | `{name, purpose}` |

**Anti-fabrication guardrails:**
1. Quotes must be **verbatim substrings** of an **expert** turn with the cited id. Matching is case- and whitespace-insensitive, and the validator maps the match back to exact `start_offset`/`end_offset` (code points) in the original turn text. Items whose quotes fail the check are dropped and reported in `dropped`.
2. The prompt forbids adding steps, values, thresholds or tool names the expert didn't say. If something is implied, the item is marked `inferred`.
3. Interviewer turns may give context but can never be the only source.

**Length:** a POC transcript (under ~50 turns) fits easily in one context window. Chunked extraction is deferred (see risks).

## W4. SOP / runbook generation
**Trigger:** manager starts it (BullMQ job). **Async.**
**Input:** accepted and edited knowledge items for the case (never `extracted` or `rejected`), plus doc type.
**Output:** structured document (purpose, scope, sections → steps with `source_item_ids`) and `open_questions`.

| Doc type | Structure |
|---|---|
| **SOP** | Purpose · Scope · Prerequisites · Safety warnings · Procedure (ordered steps) · Verification |
| **Runbook** | Overview · Symptoms index · Per-symptom sections: Diagnose → Fix → Escalate · Warnings |

**Guardrails:**
1. Every step cites at least one `source_item_id` from the input set. The validator rejects unknown ids and steps without sources.
2. Ordering and gaps: if the items don't give an order or are missing a step, the model adds an `open_question` instead of inventing the step.
3. Warnings from `warning` items are always included (a deterministic check confirms every accepted warning item is cited somewhere).
4. NestJS renders the Markdown from the structured content. The model never writes free-form Markdown.

## W5. Indexing (no LLM)
**Trigger:** document version approved (BullMQ job in NestJS).
Chunk by **section** (one chunk per section with its steps; split sections longer than ~500 tokens by step). Call `POST /v1/embeddings` with `input_type=document` and upsert into `knowledge_chunks`.

## W6. Grounded knowledge assistant
**Trigger:** user question. **Sync.**
1. NestJS embeds the question (`input_type=query`).
2. pgvector cosine top-k (k=8) over `knowledge_chunks` (approved only by construction), with a minimum similarity threshold.
3. If nothing passes the threshold, return `insufficient_knowledge` **without calling Claude**.
4. Otherwise call `/v1/assistant/answer` with the chunks.
5. Prompt: answer **only** from the provided chunks, cite chunk ids for every claim, and return `insufficient_knowledge` if the chunks don't answer the question. No general-knowledge operational advice.
6. Validation: `cited_chunk_ids` is a non-empty subset of the provided ids when `outcome=answered`.
7. UI shows citations → document version → section → knowledge items → transcript quotes (full traceability chain).

> We use structured output plus chunk-id citations instead of Anthropic's native `citations` feature, because native citations can't be combined with `output_config.format` and we need a structured `outcome` field. Native citations are a possible later upgrade for character-level spans.

---

## Traceability chain

```
Assistant answer ──cites──► knowledge_chunk ──► document_version (approved) / section
      ──steps cite──► knowledge_item ──sources──► interview_turn + verbatim quote ──► expert
```

## Evaluation (M7)

**Dataset** (`services/ai/evals/`, committed): 4–5 synthetic interview transcripts in the demo domain, **enterprise application support and production troubleshooting**, e.g. failed deployment/rollback, Kafka consumer lag and rebalance loops, poison-message handling and dead-letter topics, database connection pool exhaustion, intermittent connectivity after failover. Each has a JSON label file: expected knowledge items (type, key fields) with gold quote spans, plus deliberate traps (vague statements, interviewer-only claims, contradictions) that must **not** become items. Real-interview transcripts from M2 can be added after anonymising.

**Scorer:** matches extracted items to gold items by type and field similarity (LLM judge, or embeddings with a threshold). Reports precision, recall, quote validity, span overlap with gold, trap-leak rate, and cost/latency of the run. Output is stored as JSON so runs can be compared across prompt or model versions.

| Metric | Check |
|---|---|
| Quote validity rate | % of extracted items passing the substring check before dropping |
| Unsupported-claim rate | LLM judge plus spot check: does any SOP step state something not in its cited items? |
| Citation validity | % of assistant answers whose citations support the answer |
| Refusal correctness | Out-of-scope questions → `insufficient_knowledge` |
| Interview turn latency | p50/p95 |
