# Technical Risks and Dependencies

## External dependencies

| Dependency | Used for | Notes |
|---|---|---|
| Anthropic API | All generation workflows | Needs API key (or `ant auth login` for local dev). Costs per token. Rate limits. |
| Embedding model | Search and assistant retrieval | **Anthropic has no embeddings endpoint.** See R3. |
| pgvector | Vector storage and search | `pgvector/pgvector:pg16` image |
| BullMQ + Redis | Async jobs | |
| Anthropic Python SDK | Claude calls, structured outputs | Pin version |

## Risks

### R1. Fabricated or unsupported operational instructions (High impact)
The LLM may add plausible steps, thresholds or tool names the expert never said.
**Mitigations:** verbatim quote validation (W3); mandatory step → item citations checked against the input set (W4); `open_questions` instead of filling gaps; Markdown rendered only from structured data; human approval gate; unsupported-claim metric in the eval set.
**Residual:** a step can cite a real item and still overstate it. The reviewer UI must show sources next to each step.

### R2. Interview quality (High impact on product value)
Generic or repetitive questions miss tacit knowledge.
**Mitigations:** explicit plan and coverage tracking; intent taxonomy steering toward why, edge cases and warning signs; full transcript context each turn; review prompts against real sample interviews early (M2).
**Open question:** do we have access to a real domain expert for M2 testing?

### R3. Embedding provider
Claude doesn't produce embeddings, so we need a separate model.
**Options:** (a) local open model in the AI container, e.g. `BAAI/bge-small-en-v1.5` (384-dim): no extra key, offline, CPU is fine at POC scale, adds about 500 MB to the image; (b) Voyage AI (hosted, higher quality): another vendor and key.
**Proposal:** (a) behind an `EmbeddingProvider` interface, with dimension and model stored per chunk so switching later just means re-indexing.

### R4. Interview turn latency
Full-transcript prompts with thinking can be slow.
**Mitigations:** `low` effort for W2, prompt caching (stable prefix), measure in M2, add SSE streaming if p50 is over ~6s. Fallback: a faster model for W2 via env (quality trade-off, decided after measurement).

### R5. Structured-output schema limits
Structured outputs support a subset of JSON Schema. Deeply polymorphic `body` unions may not be expressible.
**Mitigations:** keep schemas flat (a discriminated `type` with a per-type body, validated again in Pydantic), and test schemas against the API early in M2/M3.

### R6. Model and prompt drift
Model updates or prompt edits change behaviour silently.
**Mitigations:** model id pinned in config, prompt versions recorded on every artifact, golden-set eval re-run on any prompt or model change.

### R7. Refusals
Safety classifiers may occasionally decline (e.g. content about hazardous industrial procedures).
**Mitigations:** always check `stop_reason`, server-side refusal fallback enabled, record `refused` outcomes, show a clear user-facing message.

### R8. Contract drift across three services
**Mitigations:** generated types (D4), a CI diff check, and the AI client confined to one NestJS module.

### R9. Long transcripts
Several long sessions could make single-call extraction slow or less accurate, even though they fit in the context window.
**Mitigation (deferred):** per-session or per-topic extraction with a dedupe/merge pass. POC limit is about 50 turns per session.

### R10. Sensitive data in transcripts
Experts may mention credentials, personal data or confidential details.
**POC stance:** internal demo data only, no PII handling. Production needs redaction, retention policy, access control, and an Anthropic data-retention review.

### R11. Job reliability
Duplicate or failed jobs could create duplicate items or documents.
**Mitigations:** idempotency keys per job (`caseId + run`), save results in a transaction, retries with backoff only for upstream 5xx/timeouts.

### R12. Scope creep
**Mitigation:** the out-of-scope list in architecture.md. New features go to a backlog until M7.

## Decisions (resolved)
| # | Decision |
|---|---|
| 1 | Embeddings: local `BAAI/bge-small-en-v1.5` (384-dim) behind an `EmbeddingProvider` interface |
| 2 | ORM: Prisma |
| 3 | Interview model: Claude Opus initially. Latency and cost are tracked per call, and a faster model is evaluated during M2. |
| 4 | SME approval of extracted knowledge items is **mandatory** before SOP/runbook generation (enforced in the API, not just the UI) |
| 5 | Demo domain: enterprise application support and production troubleshooting (deployment failures, Kafka processing issues, database connectivity) |
| 6 | Real expert: an application support engineer or technical lead will validate interviews in M2. **Open action:** identify and schedule them. |
| 7 | Requirements added: evaluation dataset for extraction, usage/latency/token/cost capture per workflow, transcript offsets for source traceability |
