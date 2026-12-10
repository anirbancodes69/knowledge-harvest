# Implementation Milestones

Each milestone ends in something that can be demoed, with tests. Estimates assume one to two engineers.

## M0 — Foundations (2–3 days)
- Monorepo: pnpm workspaces (`apps/web`, `apps/api`, `packages/contracts`), uv project (`services/ai`).
- `docker-compose.yml`: `postgres` (pgvector image), `redis`, `api`, `ai`, `web`, with health checks.
- Typed env config with fail-fast validation in all three services. Commit `.env.example`.
- Prisma set up, first migration enabling `vector`.
- FastAPI skeleton: `/health`, service-token auth, `LLMClient` interface plus fake.
- NestJS `ai-client` module calling `/health`.
- Contract pipeline: FastAPI OpenAPI → `packages/contracts` TS types, with a CI diff check.
- CI: lint, typecheck, unit tests for all services.

**Exit:** `docker compose up` brings everything up healthy. The web page shows api and ai health.

## M1 — Cases and users (2 days) ✅ done
- Seeded users with roles, JWT login, role guard.
- Cases CRUD and case state machine (domain service plus unit tests).
- Web: login, case list, create case, case detail.

**Exit:** a manager creates a case and assigns an expert. *(Met. Delivered: JWT login, global auth + role guards, RFC 7807 errors, case CRUD with state machine, `archive` action, expert directory endpoint, seeded demo users, web login/list/create/edit/detail pages.)*

## M2 — AI-guided interview (4–5 days) 🚧 built, awaiting live-model validation
- W1 plan and W2 next question in FastAPI (prompts v1, schemas, validators, fixture tests).
- NestJS sessions/turns endpoints, append-only transcript, coverage persistence, `ai_runs` logging.
- Web: interview chat UI with topic coverage sidebar, "complete session".
- Decide whether to add SSE streaming based on measured latency.

- Usage tracking: persist tokens, cache tokens, latency and estimated cost per call; `/usage/summary` endpoint.
- **Model evaluation:** run the same interview scenarios on Opus and one faster model, compare latency, cost and question quality, then decide the default for W2.
- **Expert validation:** an application support engineer or technical lead runs a real interview. Findings feed prompt v2. *(Needs scheduling during M0–M1.)*

**Exit:** an expert completes a 10–20 turn interview with relevant follow-ups. The transcript survives a restart. Cost and latency per turn are visible, and the W2 model decision is recorded.

## M3 — Knowledge extraction (3–4 days)
- W3 in FastAPI with quote validator.
- BullMQ extraction job, job status endpoint.
- Knowledge items and sources persistence.
- Web: item review list (accept, edit, reject), source quote drill-down that highlights the turn.

- **Evaluation dataset** (`services/ai/evals/`): 4–5 synthetic transcripts in the demo domain with hand-labelled expected items and quote spans, plus a scorer. See ai-workflows.md → Evaluation.
- Items link to transcript spans by offset, and the UI highlights the exact span.

**Exit:** extraction produces typed items. Every item links to verbatim transcript quotes with offsets. The eval script gives a baseline score.

## M4 — SOP and runbook generation (3–4 days)
- W4 in FastAPI with citation and warning validators.
- Generation job, document and version persistence, `document_version_sources`.
- Markdown rendering from structured content.
- Web: document view with per-step source chips, open-questions panel, simple structured editor (edit step text, reorder, delete; new version on save).

**Exit:** an SOP and a runbook are generated from accepted items. Each step traces to items.

## M5 — Review and approval (2–3 days)
- Submit, review and approve/reject flow. Publish transaction (supersede previous version).
- Indexing job (W5): chunking, embeddings endpoint (local model), pgvector upsert, HNSW index.
- Invariant tests: unapproved content is never indexed, superseded chunks are removed.

**Exit:** approving a version makes it searchable. Rejected and draft versions never are.

## M6 — Semantic search and grounded assistant (3 days)
- `/search` (pgvector cosine with threshold).
- W6 assistant with the `insufficient_knowledge` path and citation validation.
- Web: search page, assistant page with clickable citations through the full traceability chain.

**Exit:** questions about approved content get answers with valid citations. Out-of-scope questions get "no approved knowledge".

## M7 — Hardening and demo (2–3 days)
- Extend the eval to cover generation and the assistant; record baseline numbers.
- Playwright happy-path E2E.
- Demo seed script (one case with a realistic transcript).
- Prompt tuning from eval results. Update docs.

**Exit:** a repeatable 10-minute demo of the full flow, with eval results recorded.

**Total:** about 4–5 weeks.

## Dependency order
```
M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7
                 └── W5 embeddings work can start in parallel with M3/M4
```
