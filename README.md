# Knowledge Harvest

AI-powered enterprise knowledge preservation. Knowledge Harvest captures undocumented expertise from experienced employees through AI-guided interviews and turns it into structured, reviewed, source-traceable operational knowledge: SOPs, troubleshooting runbooks and a grounded knowledge assistant.

> **Status:** Proof of concept. **M0 and M1 complete. M2 (AI interview) built; needs live-model validation.** See [docs/milestones.md](docs/milestones.md).

## POC scope

1. Create a knowledge capture case.
2. Run an AI-guided expert interview (Claude API).
3. Ask context-aware follow-up questions.
4. Save the interview transcript.
5. Extract structured knowledge items, each linked to the transcript turns it came from.
6. Generate SOPs and runbooks from that knowledge.
7. Require human review and approval before anything is published.
8. Run semantic search over approved knowledge only.
9. Answer questions with a grounded assistant that cites approved sources.

## Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS |
| Backend / system of record | NestJS, Prisma, BullMQ |
| AI orchestration | Python, FastAPI, Pydantic, Anthropic SDK |
| LLM | Anthropic Claude (default `claude-opus-5-5`, configurable per workflow) |
| Embeddings | Local open model (default) behind a provider interface. See [risks](docs/risks.md#r3-embedding-provider) |
| Data | PostgreSQL 16 + pgvector, Redis |
| Runtime | Docker Compose |

## Quickstart

Requires Docker, Node 24 + pnpm 10, and uv (Python 3.13).

```bash
cp .env.example .env            # then replace the change-me secrets (openssl rand -hex 24)
docker compose up -d --build --wait
open http://localhost:3100      # status page: api, db, ai
```

| Service | Host URL | Notes |
|---|---|---|
| web | http://localhost:3100 | Next.js |
| api | http://localhost:4000 | Swagger UI at `/api/docs`, liveness at `/health` |
| ai | http://localhost:8000 | `/health` open, `/v1/*` needs the service token |
| postgres | localhost:5433 | pgvector enabled |
| redis | localhost:6380 | |

Host ports for Postgres, Redis and web are deliberately non-default so they don't collide with other local projects; change them in `.env`.
The default `LLM_PROVIDER=fake` runs a **scripted demo interviewer** (canned questions, no API key) so the whole flow works offline.
For real interviews set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` in `.env`, then verify the live request shape once with
`cd services/ai && LLM_PROVIDER=anthropic AI_SERVICE_TOKEN=smoke-token-0123456789 PYTHONPATH=. uv run python scripts/smoke_llm.py` (costs a few cents).

### Demo users
With `SEED_DEMO_USERS=true` (the `.env.example` default) the api seeds these users on start, all sharing `SEED_PASSWORD` from your `.env`:
`manager@example.com`, `expert@example.com`, `reviewer@example.com`, `consumer@example.com`, `admin@example.com` (all four roles).
Never enable seeding outside local/demo environments.

### Development
```bash
pnpm install
docker compose up -d --wait postgres redis
pnpm --filter @kh/api exec prisma generate
pnpm contracts:generate         # regenerate TS types after changing the AI service API
pnpm typecheck && pnpm test     # api + web + contracts
(cd services/ai && uv run pytest -q && uv run ruff check .)
```

## Documentation

| Doc | Contents |
|---|---|
| [docs/architecture.md](docs/architecture.md) | System architecture, responsibilities, key decisions, repo layout |
| [docs/data-model.md](docs/data-model.md) | Entities, relationships, state machines |
| [docs/api-contracts.md](docs/api-contracts.md) | API boundaries: Web ↔ API ↔ AI service |
| [docs/ai-workflows.md](docs/ai-workflows.md) | Core AI workflows, schemas, guardrails |
| [docs/milestones.md](docs/milestones.md) | Implementation milestones and exit criteria |
| [docs/risks.md](docs/risks.md) | Technical risks, dependencies, mitigations |

## Non-negotiable principles

- **Separation of concerns:** NestJS owns business logic and all persistence. FastAPI owns prompts, LLM calls and output validation, and stores no state.
- **Structured outputs:** every LLM response is constrained by a JSON schema and validated again with Pydantic before use.
- **Traceability:** each knowledge item cites transcript turns, each SOP/runbook step cites knowledge items, and each assistant answer cites approved document chunks.
- **No fabrication:** missing information is shown as an open question and never filled in by the model.
- **Human approval gate:** only approved document versions are indexed, searchable, or used for authoritative answers.
- **Config through environment variables;** no secrets in the repo.
