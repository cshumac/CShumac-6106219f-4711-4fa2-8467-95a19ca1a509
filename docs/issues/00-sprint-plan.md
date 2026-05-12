---
id: 00
priority: P0
status: not_started
modules: [docs]
depends_on: []
estimated_hours: 0.0
slip_class: required
---

# 00: Sprint Plan

## 8-hour timeline (post-baseline)

| Hour | Wave | Issues | Branch tag at end |
|---|---|---|---|
| 0:00–0:30 | Phase 0–10 | (bootstrap, baseline) | `baseline` |
| 0:30–1:00 | Phase 11 — verbatim PDF audit + fold deviations into specs (DONE pre-Wave 1) | (this work) | `req-aligned` |
| 1:00–4:00 | Wave 1 — Core auth/RBAC/task/audit | **01 ✅** (tag `auth-done`, merge `635a76a`), **02 ✅** (tag `rbac-done`, merge `36727ad`), **03 ✅** (tag `tasks-done`, merge `6cd3162`), **04 ✅** (tag `audit-done`, merge `2035f9a`) | `core-api-done` ✅ (`2035f9a`) |
| 4:00–5:30 | Wave 2 — Angular shell + deterministic demo seed prerequisite | **05 ✅** (tag `frontend-shell-done`, merge `5613478`), **05a ✅** (tag `frontend-shell-demo-seed-done`, merge `349d393`) | `frontend-shell-demo-seed-done` ✅ (`349d393`) |
| 5:30–7:00 | Wave 2.5 — Dashboard design refresh (chrome + slots for 08/09/11/13/14) | 05b | `frontend-shell-refreshed` |
| 7:00–8:00 | Wave 3 — RAG embeddings + chat JSON | 06, 07 | `rag-json-done` |
| 8:00–8:30 | Wave 4 — SSE streaming chat UI | 08 | `chat-ui-done` |
| 8:30–8:50 | Wave 5 — F semantic search | **09 ✅** (tag `feature-F-done`, merge `600548a`) | `feature-F-done` ✅ (`600548a`) |
| 8:50–9:10 | Wave 6 — H guardrails + adversarial tests | **10 ✅** (tag `feature-H-done`, merge `477de0f`) | `feature-H-done` ✅ (`477de0f`) |
| 9:10–9:30 | Wave 7 — D smart categorization | **11 ✅** (tag `feature-D-done`, merge `fb3decd`) | `feature-D-done` ✅ (`fb3decd`) |
| 9:30–10:00 | Wave 8 — Chat-create intent (PROMOTED to required per Module 1 eval) | **14 ✅** (tag `chat-create-done` + `advanced-ai-done`, merge `87020f7`) | `chat-create-done` ✅, `advanced-ai-done` ✅ (`87020f7`) |
| 10:00–10:30 | Wave 9 — Benchmarks + README + demo | **12 ✅** (tag `rc1`, merge `3db4c90`) | `rc1` ✅ (`3db4c90`) |
| post-budget | Stretch — Standup Report | **13 ✅** (tag `feature-C-done`, merge `be3ffa7`) | `feature-C-done` ✅ (`be3ffa7`) |

> Total budget revised from 8h → ~10.5h to absorb the chat-create promotion (issue 14, +30min), Phase 11 audit (+30min), and dashboard design refresh (issue 05b, +90min on parallel UI path). Issue 05a runs inside Wave 2's existing 1.5h slot alongside 05. The 8h figure in the PDF is a guideline — Chris's actual budget allows the extension.

## DAG

```
01 ─┬─► 02 ──► 03 ──► 04 ──► 05a ──► 06 ──┬─► 07 ──► 08*
    │                                      │       ├─► 10
    │                                      │       └─► 14*  (REQUIRED — Module 1's 10%)
    │                                      ├─► 09*
    │                                      ├─► 11*
    │                                      └─► 13* (stretch; uses seed activity)
    └──► 05 ──► 05b

* = also blocked by 05b (UI surface contract; see docs/issues/05b-dashboard-design-refresh.md)

12 (README/demo) depends on ALL above.
```

## Critical path

01 → 02 → 03 → 04 → 05a → 06 → 07 → 08 → 14 → 12  (~8.1 hours coding budget along the binding path)

UI-dependent path (in parallel, must complete before 08): 01 → 05 → 05b. With 05b's 1.5h refactor, the binding constraint stays on the 04/05a → 06/07 → 08 chain, but 05b is a hard prerequisite for every UI-touching issue (08, 09, 11, 13, 14) and cannot be skipped without forcing a mid-stream redesign.

Wave 5 (09), Wave 6 (10), Wave 7 (11) sit on the critical-path tail. Wave 8 (14) is now REQUIRED per Module 1 eval criteria (REQ-AI-EVAL-M1-005). All four are non-slippable.

## Slip order (cut FIRST under time pressure)

1. Status-change drag-and-drop (basic reorder is REQUIRED per REQ-FS-FE-003 and stays)
2. Chart visualization (PDF bonus)
3. Keyboard shortcuts (PDF bonus)
4. Visual polish (animations, micro-interactions beyond dark mode)
5. Issue 13 — Standup Report (PDF advanced feature C, stretch)

Dark/light mode toggle (REQ-FS-BONUS-002) is now included in the dashboard polish pass and is no longer a slip item.

**Hard floor — must ship:**
- All P0 (01–08, 05a, 05b, 12, 14): core PDF + Module 1 + deterministic demo seed + chat-create + dashboard design refresh
- All committed advanced (09 F, 10 H, 11 D): meets ≥2 advanced features (we ship 3)
- Drag-and-drop reorder (REQ-FS-FE-003) — CORE PDF requirement, not bonus
- Responsive design (REQ-FS-FE-004) — CORE PDF requirement, not bonus
- Dashboard design refresh (issue 05b) — frozen UI contract for downstream issues 08/09/11/13/14

## Co-review gates

- After Wave 1 (issues 01–04): parallel co-review on all four → `docs/co-review/REC2-{01..04}.md`
- After Wave 3 issue 07: security-focused co-review → `docs/co-review/REC2-07.md`
- After Wave 6 issue 10: security-focused co-review → `docs/co-review/REC2-10.md`

Co-review summaries fold into README's "AI Trade-offs & Limitations" section in Wave 8.

## Hooks ramp-up

- Phase 5 onward: `block-dangerous-git.sh` (Bash) + `module-boundary-warn.sh` (Write|Edit) — both active
- After issue 01's first passing test: enable `tdd-enforce.sh` on `Write|Edit` matcher in `.claude/settings.json` ✅ active as of `635a76a`

## Completed issues (running ledger)

| Issue | Tag | Merge | Tests | REQ-IDs satisfied |
|---|---|---|---|---|
| 01 — Auth + JWT | `auth-done` | `635a76a` | 37 (data 9, auth 9, api 19) | REQ-FS-AUTH-001..004 |
| 02 — RBAC + Org Model | `rbac-done` | `36727ad` | 101 cumulative (data 29, auth 29, api 43) — Issue 02 added 64 | REQ-FS-MODELS-001..004, REQ-FS-RBAC-001..004 |
| 03 — Task CRUD with RBAC | `tasks-done` | `6cd3162` | 180 cumulative (data 58, auth 29, api 93) — Issue 03 added 79 | REQ-FS-MODELS-005, REQ-FS-API-001..004 |
| 04 — Audit Log | `audit-done` (+ wave-1 close `core-api-done`) | `2035f9a` | 245 cumulative (data 83, auth 29, api 133) — Issue 04 added 65 | REQ-FS-RBAC-005, REQ-FS-API-005 |
| 05 — Angular Login + Dashboard Shell | `frontend-shell-done` | `5613478` | 293 cumulative (dashboard 48 added by 05; data/auth/api unchanged at 245 from post-04) | REQ-FS-FE-001..004, REQ-FS-FE-006..009 |
| 06 — RAG Embedding Pipeline + libs/ai Skeleton | tag deferred until Wave 3 close (`rag-json-done` after 07) | `dc563ec` | 366 cumulative (data 83, auth 29, ai 55, api 151, dashboard 48) — Issue 06 added 73 (ai 55 new lib, api +18 for embedding wiring) | REQ-AI-RAG-005..009, REQ-AI-LIB-001..004, REQ-AI-RBAC-005 |
| 07 — RAG Chat with RBAC | `rag-json-done` (Wave 3 close — tag at merge commit `fda99d1`) | `fda99d1` | 561 cumulative (data 116, auth 29, ai 138, api 230, dashboard 48) — Issue 07 added 195 (data +33 chat types, ai +83 RAG agent + prompts + sanitizer, api +79 chat module + integration) | REQ-AI-RAG-001..004, REQ-AI-RAG-010..011, REQ-AI-RBAC-001..004, REQ-AI-ENDPOINT-001..002 |
| 05b — Dashboard Design Refresh | `frontend-shell-refreshed` (tag at impl commit `59782b9`) | `5df3d18` | 638 cumulative (data 116, auth 29, ai 138, api 230, dashboard 125) — Issue 05b added 77 to dashboard (+6 AuthService.getClaims, +71 across topbar, sidebar-nav, layout-state, chat-trigger, chat-panel-shell, chat-panel-state, task-card, create-task-form, search-bar, insights-card, audit-card, audit.service) | REQ-FS-FE-004 (re-verified after responsive refactor) — chrome + slot contract for downstream issues 08/09/11/13/14 |
| 08 — Chat Panel SSE Streaming + Source Cards | `chat-ui-done` (Wave 4 close — tag at merge commit `e994744`) | `e994744` | 713 cumulative (data 116, auth 29, ai 152, api 260, dashboard 156) — Issue 08 added 75 (ai +14 chatStream + history + AbortSignal, api +30 streamAsk + SSE controller + history int + abort regression, dashboard +31 chat.service fetch+ReadableStream + chat-message + source-card + panel streaming wiring) | REQ-AI-FE-001..006, REQ-AI-EVAL-M1-004 — see `docs/co-review/REC2-08-handoff.md` for the round-1 review closure inventory (P1 streaming sanitization, P1 conversation history, P2 abort upstream — all closed in `70e9aed`) |
| 09 — Embedding-Powered Semantic Task Search | `feature-F-done` (Wave 5 close — tag at merge commit `600548a`) | `600548a` | 786 cumulative (data 133, auth 29, ai 152, api 298, dashboard 174) — Issue 09 added 73 (data +17 TaskSearchQuery DTO + TaskSearchResult shape + MAX_SEARCH_Q_LENGTH constant export, api +38 searchKeyword/searchSemantic services + controller validation + LIKE-escape integration + Viewer foreign-org-assignee defense + result cap + q_too_long boundary, dashboard +18 search-bar debounce + mode toggle + tasks-page wiring with searchSeq stale-response guard + score badge) | REQ-AI-ADV-F-001..004 — see `docs/co-review/REC2-09-handoff.md` for the self-review (P3 LIKE escape, P3 q length cap, both closed in `0f9eafb`) and Codex round-1 (critical Viewer org constraint, medium result cap, medium dashboard stale-response, all closed in `b2b5cfe`) closure inventory |
| 10 — Prompt-Injection Guardrails | `feature-H-done` (Wave 6 close — tag at merge commit `477de0f`) | `477de0f` | 884 + 1 skipped cumulative (data 138, auth 29, ai 208, api 335 + 1 skipped, dashboard 174) — Issue 10 added 98 (data +5 MAX_TASK_DESCRIPTION_LENGTH + Create/Update DTO boundary tests, ai +56 across canary-detector + input-sanitizer + output-validator + llm-audit.interceptor + guardrails.prompt + barrel exports, api +37 across LlmInteraction entity + TypeormLlmInteractionSink + LlmModule canary-token startup gate + ChatThrottlerGuard + LlmAuditInterceptor wiring + the 8-scenario adversarial Jest suite + chat.controller InputTooLargeError → 413 unit tests) | REQ-AI-ADV-H-001..007 — see `docs/co-review/REC2-10.md` for the security-focused 3-reviewer co-review (codex + gemini + fresh-claude with `security-focused.md` prompt): 0 critical, 6 high (streaming canary leak ×3, history bypasses sanitizer, canary substring evasion, default canary public), 2 medium (Cf/Cc strip in sanitizer, audit-emit failure logging), 2 low (task description cap, InputTooLargeError defense-in-depth test) — ALL closed in `18f22b7` + `61585de` with regression coverage |
| 11 — Smart Categorization & Auto-Tagging | `feature-D-done` (Wave 7 close — tag at merge commit `fb3decd`) | `fb3decd` | 953 + 1 skipped cumulative (data 149, auth 29, ai 233, api 350 + 1 skipped, dashboard 192) — Issue 11 added 69 (data +11 CategorizeRequest DTO + CategorizationSuggestion contract + ledger update for `task_categorize_suggested`, ai +25 across categorization.prompt versioned few-shot + CategorizationOutputSchema/CategorizationService + StubLlmClient keyword-bucketed canned responses + barrel/jest reflect-metadata setup, api +15 across CategorizeController @Roles+sanitizer+ZodError→502, CategorizeService LlmAuditInterceptor wiring + task_categorize_suggested audit row, CategorizeModule rate-limit + DI factory + AppModule register, dashboard +18 across CategorizeService HTTP wrapper + CategorizationChipComponent (click→edit→Enter/blur/Escape) + CreateTaskFormComponent debounced /categorize wiring + chip-override flow + tasks-page CreateTaskDto effort/priority mapping) | REQ-AI-ADV-D-001..008 |
| 14 — Conversational Create-Task with Confirmation | `chat-create-done` + `advanced-ai-done` (Wave 8 close — tags at merge commit `87020f7`) | `87020f7` | 1071 + 1 skipped cumulative (data 170, auth 29, ai 262, api 393 + 1 skipped, dashboard 217) — Issue 14 added 118 (data +21 ChatIntentRequest/ChatTaskDraft/ConfirmCreateTaskRequest DTOs + chat_intent_classified/task_created_via_chat audit actions, ai +29 across CreateTaskIntent prompt + IntentService discriminated-union Zod schema + StubLlmClient pattern-matched create_task vs query canned shape + intents barrel, api +43 across ChatIntentService classify+confirmCreate (LlmAuditInterceptor + canary→query collapse + chat_intent_classified audit + task_created_via_chat audit) + ChatController /chat/intent + /chat/confirm-create endpoints (Owner/Admin/Viewer for /intent, Owner/Admin only for /confirm-create) + ChatModule TasksModule import + chat-intent.int.spec.ts driving the AC's gherkin scenarios verbatim including confirmation-bypass scenario 4, dashboard +25 across DraftCardComponent (title/description/category/priority/tags/effort + Confirm/Cancel) + ChatService.intent + ChatService.confirmCreate + ChatPanelShellComponent /chat/intent-first send pipeline routing create_task → draft card / query → streamAsk + cancel/confirm/error wiring) | REQ-AI-EVAL-M1-005, REQ-AI-LIB-003, REQ-AI-ADV-A-001 (partial — create_task only), REQ-AI-ADV-A-003 |
| 12 — README + Benchmarks + Demo Polish | `rc1` (Wave 9 close — tag at merge commit `3db4c90`) | `3db4c90` | 1071 + 1 skipped cumulative (no source-tree changes; doc/script-only delta) — Issue 12 added `scripts/bench-ai.mjs` (plain Node harness mirroring StubLlmClient SHA-256 vectors + InMemoryVectorStore RBAC pre-filter + cosine ranking + buildContextBlock JSON envelope; --real gated on LLM_USE_REAL=1 + OPENAI_API_KEY), `docs/benchmarks.md` (stub-mode embedding throughput N=1/10/100, retrieval p50/p95 over 50 queries against 100-task corpus, prompt construction microseconds), and a 15-section assessment-rubric `README.md` (Setup/env-var table/seed accounts → Architecture mermaid → Data Model ERD → role × action matrix → API curl samples → Future Considerations → AI Architecture RAG diagram → Vector Store Schema → 7-defense RBAC-in-AI section → Prompt Engineering links to versioned `*.prompt.ts` files → AI Trade-offs folding REC2-07/08/09/10 closures → Performance excerpt → 15-step Demo Script → License) | REQ-FS-STRUCT-005, REQ-FS-README-001..013, REQ-AI-README-001..013, REQ-AI-BONUS-004, REQ-AI-BONUS-005, REQ-FS-VIDEO-001..006, REQ-AI-VIDEO-001..006 |
| 13 — Standup Report (Stretch C) | `feature-C-done` (post-rc1 stretch — tag at merge commit `be3ffa7`) | `be3ffa7` | 1118 + 1 skipped cumulative (data 175, auth 29, ai 279, api 411 + 1 skipped, dashboard 224) — Issue 13 added 47 (data +5 StandupBucket discriminator + StandupReport response shape + barrel coverage; ai +17 across versioned `standup-report.prompt.ts` 1.0.0 with `[STANDUP_JSON]` envelope + Nest-agnostic `StandupService` calling `chat()` for markdown output + `StubLlmClient` envelope detection that substitutes actual task titles into the canned three-section template per AC §4 + barrels; api +18 across `ReportsService` server-side bucketing into completed/started_or_updated/blocked_or_stale with RBAC scope BEFORE the LLM call (Owner: parent+children, Admin: own org, Viewer: own assignee), `ReportsController` GET /reports/standup Owner/Admin/Viewer + `ChatThrottlerGuard`, `ReportsModule` factory binding StandupService against the global LLM_CLIENT + `LlmAuditInterceptor` integration recording one LlmInteraction row per call, AppModule registration, and `reports.int.spec.ts` driving every AC scenario verbatim including the foreign-org leak trap; dashboard +7 across `ReportsService` HTTP wrapper + `parseStandupMarkdown` decomposition into MdHeading/MdParagraph/MdList blocks + `InsightsCardComponent` click-to-generate flow with idle/loading/ready/error states binding into the 05b slot) | REQ-AI-ADV-C-001..006 |
| 05a — Deterministic Demo Corpus Overlay (Wave 2 backfill, option-B rescope) | `frontend-shell-demo-seed-done` (Wave 2 close — tag at merge commit `349d393`) | `349d393` | 1162 + 1 skipped cumulative (data 175, auth 29, ai 281, api 453 + 1 skipped, dashboard 224) — Issue 05a added 44 (ai +2 `compositeTextOverride` specs on `EmbeddingIndexService.indexTask` (anchor proof + override-replaces-composite-text invariant), api +42 across `demo-seed.spec.ts` +35 (preconditions kept owner@a.org/admin@a-child.org/viewer@a-child.org untouched + foreign-org overlay via `org-b` and `owner@b.org` with `FOREIGN_ONLY_SENTINEL` marker + 33-task corpus shape covering all statuses/priorities/tags/category/assignment + RBAC scope assertions on the seeded rows + audit-log overlay limited to canonical `AuditAction` producers (33 task_created + 19 task_updated + 5 login_succeeded = 57 rows) + determinism + idempotency including TaskEmbedding row count + Codex round-1 P1 embedding-overlay closure (count match + creator-role consistent + searchByText seeded-only + auth cluster reachable at k=10 + Viewer foreign-sentinel exclusion) + Codex round-1 P2 partial-DB regression (recover from non-empty DB without demo accounts via `ensureFoundationOrgs` + `ensureFoundationUsers` check-then-insert, preserve pre-existing data, full corpus on top)) + `run-seed.spec.ts` +1 (resolvability smoke for `nx run api:seed` runner) + `seeded-search.int.spec.ts` +6 (HTTP `/tasks/search?mode=semantic` end-to-end including the natural demo phrase `'things related to authentication'` deterministic at default top-K=5 via `task-auth-001` `compositeTextOverride` anchor + the keyword-vs-semantic contrast at the same phrase + Viewer-scope foreign-org sentinel exclusion through HTTP)) | REQ-AI-RAG-005..006, REQ-AI-RBAC-002..005, REQ-AI-EVAL-M1-001..002, REQ-AI-ADV-F-002..004 (auth cluster anchored via libs/ai `compositeTextOverride` so HTTP demo path is deterministic at default top-K=5 — `task-auth-001`'s indexed vector matches `embed('things related to authentication')` for cosine 1.0); REQ-AI-ADV-C-001..005 partial (corpus supports last-24h bucketing already shipped in 13; temporal-spread + DEMO_NOW anchor remain aspirational per option-B rescope); REQ-AI-ADV-B-001..004 declined per option-B rescope (no `dedup_candidate_shown` audit kind because no consumer exists in shipped code) — see `docs/issues/05a-deterministic-demo-seed-corpus.md` "Rescope" section for the full delta vs. the original Acme/Globex spec |

## Branching

- `main` is integration; always green after each merge
- `feat/NN-<slug>` per issue
- Merge with `--no-ff` for clear issue boundary in `git log --first-parent`
- Tags at meaningful checkpoints (see timeline column above)

## Worktrees

Use only for genuine parallelism (e.g., 05 and 06 can run in parallel since 05 doesn't touch libs/ai). Place worktrees at `D:\Dev\` level:

```powershell
git worktree add ..\TurboVets-feat-05 feat/05-angular-login-dashboard
```
