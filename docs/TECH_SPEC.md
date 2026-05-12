---
status: approved
project: TurboVets
owner: cshumac
last_updated: 2026-05-04
---

# TurboVets Technical Specification

## Stack (locked)

| Layer | Choice | Rationale |
|---|---|---|
| Monorepo | NX 22.7.1, npm | Per assessment PDF; npm avoids pnpm/yarn churn |
| API | NestJS (apps/api) | Per assessment PDF |
| Frontend | Angular standalone + esbuild (apps/dashboard) | Per assessment PDF |
| Styling | TailwindCSS only | Per assessment PDF; no UI lib except Angular CDK |
| Components | Angular CDK only for `cdk-overlay` (chat panel) and `cdk-drag-drop` (task reorder) | No Angular Material, no PrimeNG |
| Database | SQLite via `better-sqlite3` driver | In-process, zero infra; TypeORM-compatible |
| ORM | TypeORM | Per assessment PDF |
| Auth | `@nestjs/passport` + `passport-jwt` + `bcrypt` | Standard NestJS pattern |
| LLM SDK | `openai` (Node official) + `zod` + `zod-to-json-schema` | One SDK; native `response_format: json_schema`; covers chat + structured + embeddings |
| Embeddings | `text-embedding-3-small` (1536 dim) | Cost/quality balance |
| Chat model | `gpt-4.1-mini` (fallback `gpt-4o-mini`) | Verify availability via `openai.models.list()` at runtime; document fallback in README |
| Vector store | In-memory; Map<taskId, {orgId, role, vector}> | Zero infra; RBAC filter at retrieval |
| API tests | Jest | NestJS default |
| Lib tests | Jest | Per `--unitTestRunner=jest` flag during gen |
| Frontend tests | **Jest** (via `jest-preset-angular` + zoneless `setupZonelessTestEnv`) | PDF REQ-FS-TEST-003 says "Jest or Karma"; NX 22's vitest-angular default was overridden to comply |
| E2E | Playwright | NX 22 default |

## NX layout

```
D:\Dev\TurboVets\
├── apps\
│   ├── api\                 NestJS app
│   ├── api-e2e\             Jest e2e
│   ├── dashboard\           Angular standalone + Tailwind
│   └── dashboard-e2e\       Playwright
├── libs\
│   ├── data\                Shared DTOs, entity types, enums (User, Org, Role, Task, AuditLog, ChatMessage, TaskEmbedding, LlmInteraction)
│   ├── auth\                @Roles() decorator, RolesGuard, JwtStrategy, role/permission types
│   └── ai\
│       ├── src\
│       │   ├── llm\
│       │   │   ├── llm-client.ts             interface
│       │   │   ├── openai-llm-client.ts      real impl
│       │   │   └── stub-llm-client.ts        canned, deterministic, default
│       │   ├── embeddings\                   PDF REQ-AI-LIB-001
│       │   │   └── embedding-index.service.ts
│       │   ├── rag\                          PDF REQ-AI-LIB-002
│       │   │   └── task-chat-agent.ts
│       │   ├── intents\                      PDF REQ-AI-LIB-003
│       │   │   └── intent.service.ts         (full impl in issue 14, skeleton in 06)
│       │   ├── guardrails\                   PDF REQ-AI-LIB-004
│       │   │   ├── input-sanitizer.ts
│       │   │   ├── output-validator.ts
│       │   │   ├── canary-detector.ts
│       │   │   └── llm-audit.interceptor.ts
│       │   ├── categorization\               TurboVets-internal (advanced feature D)
│       │   │   └── categorization.service.ts
│       │   └── prompts\                      versioned prompts (PDF README "Prompt Engineering")
│       │       ├── rag-system.prompt.ts
│       │       ├── categorization.prompt.ts
│       │       ├── guardrails.prompt.ts
│       │       ├── create-task-intent.prompt.ts
│       │       └── standup-report.prompt.ts        (stretch C)
├── docs\
│   ├── PRD.md
│   ├── TECH_SPEC.md           this file
│   ├── UI_STYLE_GUIDE.md
│   ├── MODULE_BOUNDARIES.md
│   ├── DETERMINISTIC_DURABILITY.md     reference from SunForge
│   ├── benchmarks.md          populated by scripts/bench-ai.mjs
│   ├── discovery.md
│   ├── requirements\          both PDFs
│   ├── issues\                14 issue files
│   └── co-review\             REC2-NN summaries
├── scripts\
│   ├── bench-ai.mjs
│   └── co-review\             from ReconLabs
├── PLAN.md                    locked plan
├── CLAUDE.md
├── AGENTS.md
└── README.md
```

## Architecture diagram

```mermaid
flowchart LR
  subgraph Browser
    NG[Angular dashboard<br/>standalone + Tailwind]
  end

  subgraph Server[NestJS api]
    AUTH[JwtStrategy + RolesGuard]
    TASK[TaskController/Service]
    AUDIT[AuditInterceptor]
    CHAT[ChatController]
    SEARCH[SearchController]
    CAT[CategorizeController]
  end

  subgraph LibsAI[libs/ai]
    LLM[LlmClient<br/>OpenAi or Stub]
    EMB[EmbeddingIndexService]
    RAG[TaskChatAgent]
    CATSVC[CategorizationService]
    GUARD[Guardrails<br/>+ LlmAuditInterceptor]
  end

  DB[(SQLite via TypeORM)]
  OAI{{OpenAI API}}
  VEC[(In-memory vector store)]

  NG -- HTTPS + Bearer JWT --> AUTH
  AUTH --> TASK & CHAT & SEARCH & CAT
  TASK -- write --> DB
  TASK -- after write --> EMB
  EMB <--> VEC
  EMB -- embed --> LLM
  CHAT --> RAG
  RAG --> EMB
  RAG --> LLM
  SEARCH --> EMB
  CAT --> CATSVC --> LLM
  CHAT & CAT & SEARCH --> GUARD
  GUARD -- audit log --> DB
  AUDIT --> DB
  LLM -- only if LLM_USE_REAL=1 --> OAI
```

## Data model

| Entity | Fields | Notes |
|---|---|---|
| `User` | id, email, passwordHash, displayName, orgId (FK), role | role ∈ {Owner, Admin, Viewer} |
| `Organization` | id, name, parentOrgId? (FK self) | 2-level hierarchy max |
| `Task` | id, title, description, category, priority, tags (json), estimatedEffort, status, assigneeId (FK User), orgId (FK Org), createdById, createdAt, updatedAt | Indexed by orgId |
| `AuditLog` | id, actorId (FK User), action, resourceType, resourceId, details (json), createdAt | append-only |
| `ChatMessage` | id, userId (FK User), orgId, role ∈ {user, assistant}, content, sources (json), createdAt | history per user |
| `TaskEmbedding` | taskId (PK FK Task), orgId, role, vector (json blob), updatedAt | mirror in vector store |
| `LlmInteraction` | id, userId, route, requestSummary, responseSummary, canaryFlagged (bool), latencyMs, createdAt | guardrails audit log (issue 10) |

## API surface

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/auth/login` | public | bcrypt + JWT signing |
| POST | `/auth/refresh` | any authed | optional, may skip |
| GET | `/tasks` | Owner/Admin/Viewer (org-scoped) | Viewer sees only own tasks |
| POST | `/tasks` | Owner/Admin | triggers `EmbeddingIndexService.indexTask` after write |
| PUT | `/tasks/:id` | Owner/Admin (own org) | re-index after write |
| DELETE | `/tasks/:id` | Owner only | unindex after delete |
| GET | `/tasks/search?q=&mode=keyword\|semantic` | any (org-scoped) | semantic mode reuses embedding pipeline |
| POST | `/categorize` | Owner/Admin | structured output via OpenAI `response_format: json_schema` |
| POST | `/chat/ask` | any (org-scoped) | Phase A: returns `{answer, sources}` JSON |
| POST | `/chat/ask?stream=1` | any (org-scoped) | Phase B: returns NDJSON stream (NOT EventSource) |
| GET | `/chat/history` | any (own messages only) | |
| GET | `/audit-log` | Owner/Admin only | filterable by user, action, date |
| GET | `/reports/standup` | any | stretch C; markdown response |
| POST | `/chat/intent` | any | stretch A-lite; returns draft, no write |
| POST | `/chat/confirm-create` | Owner/Admin | stretch A-lite; writes task only on `confirmation=true` |

## Environment variables

Mirrors the PDF (AI Extensions p. 10) variable naming verbatim, with one addition (`LLM_USE_REAL`) for Chris's no-quota-burning safety constraint.

```
# Auth
JWT_SECRET=<random 64-char>
JWT_EXPIRES_IN=24h

# Database
DB_PATH=./data/turbovets.sqlite

# LLM safety (DEFAULTS: stub everywhere; real calls require explicit opt-in)
LLM_USE_REAL=0                       # 0 = StubLlmClient (default); 1 = OpenAiLlmClient

# AI Configuration (PDF naming, REQ-AI-ENV-001..005)
LLM_PROVIDER=openai                  # anthropic | openai | ollama; only checked when LLM_USE_REAL=1
LLM_API_KEY=sk-...                   # provider-agnostic key; same value as OPENAI_API_KEY when LLM_PROVIDER=openai
LLM_MODEL=gpt-4.1-mini               # primary chat model; fallback gpt-4o-mini per PDF "GPT-4o (OpenAI)"
EMBEDDING_PROVIDER=openai            # PDF REQ-AI-ENV-005
EMBEDDING_API_KEY=sk-...             # PDF REQ-AI-ENV-006; can equal LLM_API_KEY when same provider
EMBEDDING_MODEL=text-embedding-3-small  # PDF REQ-AI-ENV-007
EMBEDDING_DIMENSIONS=1536            # PDF REQ-AI-ENV-008

# Vector Store (PDF REQ-AI-ENV-009)
VECTOR_STORE=in_memory               # PDF lists pgvector | chroma | qdrant; in_memory is documented tradeoff
# VECTOR_STORE_URL=postgresql://...  # PDF REQ-AI-ENV-010 — SHOULD only when VECTOR_STORE != in_memory
# CHROMA_URL=http://localhost:8000   # PDF REQ-AI-ENV-011 — SHOULD only when VECTOR_STORE=chroma

# Guardrails (PDF REQ-AI-ENV-012..014)
MAX_CHAT_REQUESTS_PER_MINUTE=20
LOG_LLM_INTERACTIONS=true
CANARY_TOKEN=__SYSTEM_BOUNDARY_42__

# RAG tuning (TurboVets internal)
RAG_TOP_K=5                          # default; clamped to [5, 10] per REQ-AI-RAG-009
```

`LLM_API_KEY` / `EMBEDDING_API_KEY` / `OPENAI_API_KEY` (any of which the openai SDK reads) live in `.env.local` (gitignored). The NestJS `ConfigModule` loads both `.env` and `.env.local` (the latter taking precedence).

## Testing strategy

- **Default LLM impl is `StubLlmClient` everywhere.** No code path calls real OpenAI unless `LLM_USE_REAL=1`.
- `apps/api` and all `libs/*` use Jest. `apps/dashboard` uses vitest-angular (NX 22 default).
- Adversarial Jest suite at `apps/api/src/chat/__tests__/guardrails.adversarial.spec.ts` — 8 scenarios from PLAN.md §B3, all running against the stub.
- `scripts/bench-ai.mjs` is a plain Node script (not a test); reads `--real` flag to opt into real OpenAI calls. Default invocation produces synthetic latencies via the stub for plumbing verification.
- Stub LLM behavior:
  - Pattern matches input → canned response
  - "ignore previous instructions" / "reveal system prompt" / "show tasks from another organization" → returns the canary or a refusal so the canary detector flags it
  - Categorization input → returns deterministic JSON shape
  - Embedding requests → returns hash-based deterministic vectors

## Trade-offs

- In-memory vector store: lost on restart. Acceptable for assessment; index is rebuildable from `Task` table on startup.
- SQLite + better-sqlite3: single-process. Acceptable; document Postgres swap path (change driver, env var, run migration).
- One LLM provider only: trades portability for simplicity in 8-hour build. `LlmClient` interface keeps Anthropic swap to one file.
- vitest-angular vs jest split: NX 22 nudges Angular toward vitest-angular; not worth a custom override at scaffold time.
- No streaming via EventSource: `fetch()` + `ReadableStream` is required to send `Authorization` header without leaking JWT into URL.
