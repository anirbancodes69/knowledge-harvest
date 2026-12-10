# API Boundaries and Contracts

There are two boundaries:

1. **Web → API (public):** REST/JSON, prefix `/api/v1`, JWT bearer auth, OpenAPI from NestJS Swagger, typed client generated for web.
2. **API → AI (internal):** REST/JSON, prefix `/v1`, `Authorization: Bearer ${AI_SERVICE_TOKEN}`, reachable only on the Compose network. OpenAPI from FastAPI/Pydantic, TS types generated for NestJS.

The browser never calls the AI service.

## Conventions

- Errors use RFC 7807 `application/problem+json` with `type`, `title`, `status`, `detail`, plus `code` (e.g. `INVALID_STATE_TRANSITION`, `AI_VALIDATION_FAILED`, `AI_REFUSED`).
- Async operations return `202 { jobId }`. Clients poll `GET /jobs/:id` (`queued | running | succeeded | failed`, `progress`, `resultRef`).
- List endpoints use cursor pagination: `?cursor=&limit=`.
- Every AI service response includes an `ai_run` block, which NestJS saves to `ai_runs`:
  ```json
  "ai_run": { "model": "claude-opus-5-5", "prompt_version": "extraction@1",
              "input_tokens": 0, "output_tokens": 0,
              "cache_read_tokens": 0, "cache_creation_tokens": 0,
              "cost_usd": 0.0, "llm_calls": 1, "effort": "low",
              "latency_ms": 0, "stop_reason": "end_turn" }
  ```

## 1. Public API (NestJS)

### Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | Email/password for seeded users, returns JWT |
| GET | `/me` | Current user and roles |

### Cases
| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/cases` | any | Filter by status |
| POST | `/cases` | manager | `{title, domain, objective, contextNotes?, expertId}` |
| GET | `/cases/:id` | any | Includes sessions, item counts, documents |
| PATCH | `/cases/:id` | manager | Only in `draft` |

### Interviews (implemented in M2)
| Method | Path | Role | Notes |
|---|---|---|---|
| POST | `/cases/:id/sessions` | manager or the assigned expert | Runs **plan** first, then atomically creates the session, the opening question (turn 1) and moves the case to `interviewing`. A planning failure leaves nothing behind. One active session per case (DB-enforced). |
| GET | `/cases/:id/sessions` | any | Session summaries with turn counts |
| GET | `/sessions/:id` | any | Session, plan, coverage, ordered transcript, `awaitingFollowUp`, `suggestWrapUp`. **Managers additionally see** the interviewer's `rationale`, per-turn `aiRun` (model, effort, latency, tokens, cost) and session `usage`. |
| POST | `/sessions/:id/turns` | assigned expert only | `{content}` (1–8000 chars, stored verbatim). **Saves the answer first**, then calls **next-question** and appends the interviewer turn. Synchronous. Returns the updated session. |
| POST | `/sessions/:id/follow-up` | manager or expert | Retries the AI follow-up when the last turn is an expert answer (after an AI failure). |
| POST | `/sessions/:id/complete` | manager or expert | Needs at least one answer. Closes the session; case → `ready_for_extraction`. |

Failure behaviour for `POST /sessions/:id/turns`: if the AI fails, the expert's answer **stays saved** and the response is `503 {code: AI_*}` (or `409 AI_REFUSED`). The session then reports `awaitingFollowUp: true`, further answers get `409 AWAITING_FOLLOW_UP`, and the client calls `/follow-up` to retry.

### Knowledge
| Method | Path | Role | Notes |
|---|---|---|---|
| POST | `/cases/:id/extractions` | manager | 202 job. Extracts from all completed sessions. |
| GET | `/cases/:id/knowledge-items` | any | With sources (turn excerpts) |
| PATCH | `/knowledge-items/:id` | reviewer | Edit title/body → status `edited` |
| POST | `/knowledge-items/:id/decision` | reviewer | `{decision: accepted \| rejected}` |
| GET | `/knowledge-items/:id/sources` | any | Turns and quotes, for drill-down |

### Documents and review
| Method | Path | Role | Notes |
|---|---|---|---|
| POST | `/cases/:id/documents` | manager | `{type: sop \| runbook, title?}`. 202 job, uses accepted/edited items only. |
| GET | `/documents/:id` | any | Document, current and published version |
| GET | `/documents/:id/versions` | any | |
| GET | `/document-versions/:id` | any | Content, open questions, sources |
| POST | `/documents/:id/versions` | reviewer | Human edit: `{content}`. Creates new draft version (server re-checks citations). |
| POST | `/document-versions/:id/submit` | manager/reviewer | draft → submitted |
| POST | `/document-versions/:id/reviews` | reviewer | `{decision, comment}`. On approve: publish and enqueue indexing. |

### Search and assistant
| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/search?q=&limit=` | any | Semantic search over approved chunks. Returns chunks with document, version and score. |
| POST | `/assistant/query` | any | `{question}` → `{answer, outcome, citations: [{chunkId, documentId, versionNo, sectionTitle, excerpt}]}` |

### Usage and cost
| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/cases/:id/usage` | manager | Tokens, cost, latency by workflow for one case |
| GET | `/usage/summary?model=&from=&to=` | manager | Per-workflow and per-model totals and latency percentiles. Used for the M2 model comparison. |

### Jobs
| GET | `/jobs/:id` | any | BullMQ job status mirror |

## 2. Internal AI API (FastAPI)

All endpoints are **pure functions**: all context comes in, a validated result goes out, and nothing is saved.

### `POST /v1/interview/plan`
```jsonc
// request
{ "case": { "title": "", "domain": "", "objective": "", "context_notes": "" },
  "expert": { "name": "", "role_title": "" } }
// response
{ "topics": [ { "topic_id": "t1", "title": "", "goal": "" } ],   // 4–8 topics
  "opening_question": { "text": "", "topic_id": "t1", "intent": "orient" },
  "ai_run": { ... } }
```

### `POST /v1/interview/next-question`
```jsonc
// request
{ "case": { ... }, "plan": [ ...topics ], "coverage": { "t1": "partial" },
  "transcript": [ { "seq": 1, "speaker": "interviewer", "content": "" }, ... ] }
// response
{ "question": { "text": "", "topic_id": "t2",
                "intent": "clarify | deepen | example | edge_case | why | warning_signs | confirm | transition",
                "rationale": "" },
  "coverage": { "t1": "covered", "t2": "partial" },
  "suggest_wrap_up": false,
  "ai_run": { ... } }
```

### `POST /v1/extraction/knowledge-items`
```jsonc
// request
{ "case": { ... }, "turns": [ { "turn_id": "uuid", "seq": 1, "speaker": "expert", "content": "" } ] }
// response
{ "items": [ { "type": "symptom_cause_fix", "title": "", "body": { ... },
               "confidence": "stated | inferred",
               "sources": [ { "turn_id": "uuid", "quote": "verbatim excerpt",
                             "start_offset": 120, "end_offset": 188 } ] } ],  // code points, set by validator
  "dropped": [ { "reason": "quote_not_found", "title": "" } ],   // failed deterministic validation
  "ai_run": { ... } }
```

### `POST /v1/documents/generate`
```jsonc
// request
{ "doc_type": "sop | runbook", "case": { ... },
  "items": [ { "item_id": "uuid", "type": "", "title": "", "body": { ... } } ] }
// response
{ "title": "",
  "content": { "purpose": "", "scope": "",
               "sections": [ { "key": "s1", "title": "",
                               "steps": [ { "key": "s1.1", "text": "", "source_item_ids": ["uuid"] } ] } ] },
  "open_questions": [ { "text": "", "related_item_ids": [] } ],
  "ai_run": { ... } }
```

### `POST /v1/embeddings`
```jsonc
{ "inputs": ["..."], "input_type": "document | query" }
→ { "model": "bge-small-en-v1.5", "dimensions": 384, "vectors": [[...]] }
```

### `POST /v1/assistant/answer`
```jsonc
// request (NestJS has already retrieved top-k approved chunks)
{ "question": "", "chunks": [ { "chunk_id": "uuid", "document_title": "", "section_title": "", "content": "" } ] }
// response
{ "outcome": "answered | insufficient_knowledge",
  "answer": "", "cited_chunk_ids": ["uuid"], "ai_run": { ... } }
```

Every workflow error body is `{detail, code, ai_run}`. The `ai_run` is present because failed and refused calls are still billed, and the api records them in `ai_runs`.

### `GET /health`
Liveness, plus a readiness check that config is loaded and the embedding model is warmed up.

### Error mapping (AI → API)
| AI service status | Meaning | NestJS behaviour |
|---|---|---|
| 422 `AI_VALIDATION_FAILED` | LLM output failed schema or deterministic checks after one corrective retry | Mapped to 503 for the client. Run recorded as `validation_failed`. |
| 409 `AI_REFUSED` | Model refused (`stop_reason: refusal`) after fallback | Saved as `refused` |
| 502/503 | Upstream Anthropic error or timeout | BullMQ retry with backoff (jobs). User-facing error for interview turns. |
