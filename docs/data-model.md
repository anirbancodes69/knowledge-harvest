# Data Model

PostgreSQL 16 with the `vector` extension. The schema is owned by NestJS (Prisma). All ids are UUIDs, and every table has `created_at` / `updated_at`.

## Entity relationship overview

```
users ─┬─< knowledge_cases (created_by, expert_id)
       └─< reviews (reviewer_id)

knowledge_cases ─┬─< interview_sessions ─< interview_turns
                 ├─< knowledge_items ─< knowledge_item_sources >─ interview_turns
                 └─< documents ─< document_versions ─┬─< document_version_sources >─ knowledge_items
                                                     ├─< reviews
                                                     └─< knowledge_chunks (approved only, with embedding)

ai_runs        (audit log of every AI call; referenced by turns/items/versions)
assistant_queries (Q&A audit; cites knowledge_chunks)
```

## Entities

### users
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| email | text unique | |
| name | text | |
| roles | text[] | `manager`, `expert`, `reviewer`, `consumer` |
| password_hash | text | POC-only local auth |

### knowledge_cases
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| title | text | e.g. "Kiln #3 restart after power loss" |
| domain | text | Free text area/system |
| objective | text | What knowledge we want to capture. Drives the interview plan. |
| context_notes | text null | Background provided by the manager |
| expert_id | uuid FK users | |
| created_by | uuid FK users | |
| status | enum | see state machine |

### interview_sessions
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK | A case may have several sessions |
| status | enum | `active`, `completed`, `abandoned` |
| plan | jsonb | Topic outline from the planning workflow: `[{topic_id, title, goal}]` |
| coverage | jsonb | `{topic_id: "not_started" \| "partial" \| "covered"}`, updated each turn |
| started_at / ended_at | timestamptz | |

### interview_turns (append-only transcript)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| session_id | uuid FK | |
| seq | int | Unique per session, gapless |
| speaker | enum | `interviewer` (AI) or `expert` |
| content | text | Verbatim. Never edited after insert. |
| meta | jsonb | For AI turns: `{topic_id, intent, rationale}` |
| ai_run_id | uuid FK null | |

The transcript is immutable. If an expert needs to correct something, they add a new turn.

### knowledge_items
Atomic units of extracted knowledge.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK | |
| type | enum | `procedure_step`, `decision_rule`, `symptom_cause_fix`, `warning`, `prerequisite`, `fact`, `tool_or_resource` |
| title | text | |
| body | jsonb | Type-specific structured payload (see ai-workflows.md) |
| confidence | enum | `stated` (explicitly said), `inferred` (summarised from several turns) |
| status | enum | `extracted`, `accepted`, `edited`, `rejected` |
| extraction_run_id | uuid FK ai_runs | |

### knowledge_item_sources
| Column | Type | Notes |
|---|---|---|
| knowledge_item_id | uuid FK | |
| turn_id | uuid FK interview_turns | |
| quote | text | Verbatim excerpt, checked to be a substring of the turn |
| start_offset | int | Start of the quote within `interview_turns.content` |
| end_offset | int | End (exclusive). `content[start:end] == quote` is a tested invariant. |
| PK | (knowledge_item_id, turn_id, start_offset, end_offset) | |

Rule: every item has at least one source.

**Offset unit:** Unicode code points (Python's native string indexing). JavaScript clients must slice with `Array.from(content)`, not `String.slice`, or emoji and other astral characters will shift highlights. Offsets are computed by the AI service's quote validator and re-verified by NestJS before saving. Because turns are immutable, offsets never go stale.

### documents
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK | |
| type | enum | `sop`, `runbook` |
| title | text | |
| status | enum | `draft`, `in_review`, `approved`, `rejected`, `archived` |
| current_version_id | uuid FK null | Latest version |
| published_version_id | uuid FK null | Latest **approved** version, used for search |

### document_versions (immutable once submitted)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| document_id | uuid FK | |
| version_no | int | |
| content | jsonb | Structured SOP/runbook (sections → steps), each step with `source_item_ids` |
| open_questions | jsonb | Gaps the generator could not fill from sources |
| rendered_markdown | text | Derived from content for display and export |
| origin | enum | `ai_generated`, `human_edited` |
| ai_run_id | uuid FK null | Model and prompt version provenance |
| status | enum | `draft`, `submitted`, `approved`, `rejected`, `superseded` |
| created_by | uuid FK users | |

### document_version_sources
Flattened from `content` so it can be queried ("which documents depend on this item?").

| Column | Type |
|---|---|
| document_version_id | uuid FK |
| step_ref | text (e.g. `s2.3`) |
| knowledge_item_id | uuid FK |

### reviews
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| target_type | enum | `document_version` (POC also allows `knowledge_item`) |
| target_id | uuid | |
| reviewer_id | uuid FK users | |
| decision | enum | `approved`, `rejected`, `changes_requested` |
| comment | text | |

Rule: the reviewer must have the `reviewer` role. If the reviewer edited the version themselves, the change is still recorded as a human-edited version before approval.

### knowledge_chunks (search index; approved content only)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| document_version_id | uuid FK | Must reference an `approved` version |
| document_id | uuid FK | Denormalised for filtering |
| chunk_key | text | e.g. `s2` (section) |
| content | text | Section text including step text |
| source_item_ids | uuid[] | For drill-down |
| embedding | vector(384) | Dimension depends on embedding model (config) |
| embedding_model | text | |

Index: HNSW on `embedding` with `vector_cosine_ops`. When a newer version is approved, the chunks for the superseded version are deleted in the same transaction that publishes the new one.

### ai_runs (audit)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| workflow | enum | `interview_plan`, `next_question`, `extraction`, `doc_generation`, `embedding`, `assistant_answer` |
| model | text | |
| prompt_version | text | e.g. `extraction@3` |
| status | enum | `succeeded`, `failed`, `validation_failed`, `refused` |
| input_tokens / output_tokens | int | |
| cache_read_tokens / cache_creation_tokens | int | Prompt-cache usage |
| cost_usd | numeric(12,6) | Estimated from the price table in AI-service config (per model, per token class). Estimate, not an invoice. |
| latency_ms | int | Wall-clock for the whole workflow call |
| llm_calls | int | Number of Claude requests, including validation retries |
| effort | text | Effort level used |
| case_id / session_id | uuid FK null | For cost roll-ups per case and per interview |
| job_id | text null | BullMQ job that triggered it |
| error | text null | |

Prompts and responses are not stored in full in the POC. Inputs can be rebuilt from the transcript plus the prompt version.

Roll-ups (cost per case, per workflow, p50/p95 latency per model) are SQL views over this table, exposed by `GET /cases/:id/usage` and `GET /usage/summary`. This is what we use to compare models in M2.

### assistant_queries
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| question | text | |
| answer | text | |
| cited_chunk_ids | uuid[] | |
| outcome | enum | `answered`, `insufficient_knowledge`, `refused` |
| ai_run_id | uuid FK | |

## State machines (enforced in NestJS domain services)

**knowledge_cases.status** (implemented in `apps/api/src/cases/case-state.ts`)
```
draft ─► interviewing ─► ready_for_extraction ─► extracting ─► knowledge_review ─► documenting
              ▲                │  ▲                  │              │  ▲               │
              └────────────────┘  └──────────────────┘              │  └───────────────┘
                new session         extraction failed               └─► ready_for_extraction (re-extract)

Any status except archived ──► archived (terminal)
```
Only `draft` cases can be edited. Transitions are conditional updates (`WHERE status = <read status>`), so concurrent changes cannot both win.

**document_versions.status**
```
draft ──submit──► submitted ──approve──► approved ──(newer approved)──► superseded
                     │
                     └──reject / changes_requested──► rejected  (edit → new draft version)
```
Approving a version (one DB transaction): set the version to `approved`, mark the previous approved version `superseded`, update `documents.published_version_id`, delete old chunks, enqueue an indexing job. Chunks become searchable only after the job finishes.

## Invariants (tested)
1. `interview_turns` are never updated or deleted.
2. Every `knowledge_item` has at least one `knowledge_item_source`, and each quote is a substring of its turn's content.
3. Every step in `document_versions.content` has at least one `source_item_id`, and each one belongs to the same case and is not `rejected`.
4. `knowledge_chunks` only reference versions with status `approved`.
5. Assistant citations are a subset of the chunks retrieved for that query.
