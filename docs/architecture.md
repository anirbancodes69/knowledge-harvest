# Architecture

## 1. Requirements analysis

### Actors
| Role | Responsibility in POC |
|---|---|
| **Knowledge Manager** | Creates cases, assigns an expert, starts extraction and document generation |
| **Expert** | Answers interview questions |
| **Reviewer** | Edits and approves or rejects knowledge items and documents |
| **Consumer** | Searches approved knowledge and asks the assistant questions |

For the POC, one user can hold several roles. Roles exist so the approval gate can be enforced.

### Core flow
```
Case ──► Interview (N turns) ──► Extraction ──► Knowledge items ──► SOP / Runbook draft
                                               (reviewed)          (reviewed + approved)
                                                                          │
                                                          Index (approved only)
                                                                          ▼
                                                     Semantic search + grounded assistant
```

### What makes this product hard (where design effort goes)
1. **Interview quality.** Follow-up questions must find tacit knowledge (edge cases, the reasons behind steps, warning signs) instead of reading from a fixed questionnaire.
2. **Faithfulness.** The output is operational instructions, so a made-up step is a safety problem, not a cosmetic one.
3. **Traceability.** Every claim must link back to what the expert actually said.
4. **Governance.** The line between draft and approved knowledge has to be enforced in the data layer, not just shown in the UI.

### Explicitly out of scope for POC
SSO/OIDC, multi-tenancy, fine-grained RBAC, voice/audio capture, file attachments, notifications, real-time collaborative editing, Kubernetes, analytics dashboards, hybrid (keyword + vector) search, multi-language.

## 2. System architecture

```
┌──────────────────────┐   HTTPS/JSON (+SSE)   ┌───────────────────────────────┐
│  web  (Next.js)      │ ────────────────────► │  api  (NestJS)                │
│  UI only, no secrets │                       │  • REST API, auth, RBAC       │
└──────────────────────┘                       │  • Domain logic + state       │
                                               │    machines                   │
                                               │  • Prisma → PostgreSQL        │
                                               │  • BullMQ producers/workers   │
                                               │  • pgvector similarity query  │
                                               └───────┬───────────────┬───────┘
                                                       │ internal HTTP │ Redis
                                                       │ (service token)│ (BullMQ)
                                               ┌───────▼───────┐ ┌─────▼─────┐
                                               │ ai (FastAPI)  │ │  redis    │
                                               │ • Prompts     │ └───────────┘
                                               │ • Claude calls│
                                               │ • Schema      │ ┌───────────────────┐
                                               │   validation  │ │ postgres+pgvector │
                                               │ • Embeddings  │ │ (owned by api)    │
                                               │ STATELESS     │ └───────────────────┘
                                               └───────┬───────┘
                                                       │ HTTPS
                                               ┌───────▼───────┐
                                               │ Anthropic API │
                                               └───────────────┘
```

### Responsibilities

| Service | Owns | Does **not** do |
|---|---|---|
| **web** | Pages, forms, transcript/chat UI, review UI, source drill-down | Talk to FastAPI or the DB, hold API keys |
| **api** | Users, cases, sessions, transcripts, knowledge items, documents, versions, reviews, approval rules, jobs, indexing, vector queries, audit of AI runs | Build prompts or call Claude |
| **ai** | Prompt templates (versioned), Claude calls, structured-output schemas, deterministic post-validation (quote checks, citation checks), embeddings | Persist anything or decide business state |

### Key architectural decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | **The AI service is stateless.** NestJS sends all context in each request. | One owner for the DB schema. The AI service is easy to test with fixtures and can be swapped or scaled on its own. |
| D2 | **The browser only talks to NestJS.** | One auth boundary. The AI service stays on the internal network. |
| D3 | **Long AI work runs as BullMQ jobs in NestJS** (extraction, document generation, indexing). Interview turns are synchronous. | Extraction and generation can take tens of seconds, so jobs give retries and progress. An interview turn has to feel conversational. |
| D4 | **Contracts come from code.** FastAPI's Pydantic models produce OpenAPI, which produces TS types for NestJS. NestJS Swagger produces a TS client for web. | Types stay in sync across services, and CI fails when a contract drifts. |
| D5 | **Prisma for the schema and migrations.** Raw SQL only for pgvector columns and similarity queries. | Common NestJS choice. Only about 2 queries need vector SQL. (Drizzle is the alternative if the team prefers it.) |
| D6 | **Only approved document versions are embedded.** Search and the assistant read from `knowledge_chunks`, which only holds rows for approved versions. | Makes "only approved knowledge is authoritative" a property of the data, not a filter someone can forget. |
| D7 | **Model id, effort level and prompt version are config,** and are recorded on every AI run and generated artifact. | Reproducibility and auditability. Models can be swapped without code changes. |
| D8 | **Anthropic SDK structured outputs** (`output_config.format` / `messages.parse`) plus Pydantic re-validation and deterministic checks. | Schema-valid JSON isn't enough. Faithfulness checks run in code. |
| D9 | **Interview responses start non-streaming,** with SSE added only if latency requires it. | Keeps M2 simple. Question generation runs at `low` effort for speed. |

## 3. Repository layout (proposed)

```
knowledge-harvest/
├── apps/
│   ├── web/                 # Next.js
│   └── api/                 # NestJS (modules: auth, cases, interviews, knowledge,
│                            #   documents, reviews, search, assistant, jobs, ai-client)
├── services/
│   └── ai/                  # FastAPI (routers, workflows/, prompts/, schemas/, validators/)
├── packages/
│   └── contracts/           # Generated TS types from ai OpenAPI + api OpenAPI
├── docs/
├── docker-compose.yml
├── .env.example
└── package.json             # pnpm workspaces (TS); uv for Python
```

### NestJS module boundaries
`auth` · `users` · `cases` · `interviews` (sessions + turns) · `knowledge` (items + sources) · `documents` (documents + versions) · `reviews` (approval rules) · `indexing` (job: chunk + embed approved versions) · `search` · `assistant` · `ai-client` (typed HTTP client for FastAPI, the only module that calls it) · `ai-runs` (audit log).

## 4. Configuration and secrets

- Each service reads typed, validated env config at startup and fails fast on missing values (NestJS `@nestjs/config` + zod, FastAPI `pydantic-settings`).
- `ANTHROPIC_API_KEY` exists **only** in the `ai` container.
- `AI_SERVICE_TOKEN` is a shared secret checked on every api → ai request.
- `.env.example` is committed. `.env` is git-ignored.
- Per-workflow model and effort: `AI_MODEL_INTERVIEW`, `AI_EFFORT_INTERVIEW`, `AI_MODEL_EXTRACTION`, and so on, all defaulting to `claude-opus-5-5`.

## 5. Testing strategy

| Layer | Approach |
|---|---|
| api domain | Unit tests for state machines and approval rules (e.g. "cannot index an unapproved version") |
| api integration | Jest + Postgres/Redis from Compose (or Testcontainers). The AI client is mocked at the HTTP boundary. |
| ai | pytest. The Claude client sits behind an interface, and a fake returns recorded fixtures. Validators get full unit-test coverage. |
| Contracts | CI regenerates OpenAPI and TS types and fails on diff |
| AI quality | Small golden set (3–5 synthetic interview transcripts) with an eval script for extraction faithfulness and citation validity. Run by hand because it costs money. |
| E2E | One Playwright happy path: case → interview → extract → generate → approve → ask (M7) |

## 6. Implementation notes from M0

Choices made while building the foundation that differ from or refine the plan above:

| Topic | Decision | Why |
|---|---|---|
| NestJS version | **11.x**, not 12 | NestJS 12 is ESM-only. That would force `.js` import suffixes and experimental Jest ESM mode across the api for no POC benefit. Revisit when upgrading post-POC. |
| Prisma | 7.x with the `prisma-client` generator (output `apps/api/src/generated/`, git-ignored) and the `@prisma/adapter-pg` driver adapter | Prisma 7 requires a driver adapter and `prisma.config.ts`. `prisma` and `@prisma/client` must stay on the same version. |
| TypeScript | 5.x | Nest tooling does not yet support the TS 7 native compiler |
| Health endpoints | `GET /health` on api and ai are unauthenticated liveness probes. `GET /v1/status` on ai needs the service token. `GET /api/v1/system/health` on api reports api/db/ai state without throwing. | Docker health checks cannot send secrets. Everything beyond liveness stays authenticated. |
| Contracts | `packages/contracts/openapi/ai.json` is committed along with generated `src/ai.generated.ts`. CI regenerates and fails on any diff. | Drift between FastAPI and the api client is caught at PR time. |
| Migrations | The api container runs `prisma migrate deploy` on start | Acceptable for a single-instance POC. Use a separate migration job in production. |
| Embedding model | Not loaded yet. The `/v1/embeddings` endpoint and sentence-transformers dependency arrive in M5. | Avoids a ~2 GB torch image before it is needed. |
| Host ports | Postgres 5433, Redis 6380, web 3100 | Avoid clashing with other local projects. Configurable in `.env`. |
| Auth | JWT bearer (8h) from `POST /auth/login`. Global `JwtAuthGuard` + `RolesGuard`, with `@Public()` and `@Roles()` decorators. Web stores the token in an **httpOnly cookie** and calls the api from server components/actions, so browser JS never sees it. | Smallest safe POC auth. Role claims live in the token, so role changes take effect at next login. No refresh tokens or rate limiting yet. |
| Errors | All api errors are `application/problem+json` with a stable `code` (`ProblemDetailsFilter`) | Matches the contract in api-contracts.md |
| Validation | zod schemas + `ZodValidationPipe` | Reuses the env-validation approach. Request bodies are not yet in the Swagger schema. |
