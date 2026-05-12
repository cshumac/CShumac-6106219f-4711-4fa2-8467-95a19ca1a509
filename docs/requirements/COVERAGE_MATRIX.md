---
status: extraction_audited
generated_by: claude-opus-4-7 (general-purpose agent)
generated_at: 2026-05-04
audited_by: codex CLI (GPT-5)
audited_at: 2026-05-05
audit_verdict: pass-with-minor-issues
audit_log: docs/co-review/codex-requirements-audit.md
---

# TurboVets Requirement Coverage Matrix

> One row per REQ-ID from REQUIREMENTS.md.
> Extraction audited by codex (see `docs/co-review/codex-requirements-audit.md`):
> 0 critical, 3 minor, 1 nit — all addressed in REQUIREMENTS.md (curly quote restoration, RAG-004 marked as diagram summary, ENDPOINT-001 references its fenced block, ENV-010 reclassified MUST→SHOULD as conditional on ChromaDB choice).
>
> Status values:
> - `unverified` — extraction-only; no issue claims it yet
> - `compliant` — current code/docs satisfy this REQ verbatim
> - `partial` — partially satisfied; gap noted
> - `deviation` — deliberate or accidental divergence; requires fix or documented tradeoff
> - `deferred` — optional or stretch scope intentionally not shipped; rationale recorded
> - `missing` — REQ has no current owner / not in any issue
> - `external` — repo is ready, but final evidence is outside git (recorded video, hosted link, portal submission, repo slug)
>
> Update `Satisfied by` with issue NN when the issue file claims it.

## Issue ↔ REQ ownership (authoritative — read issue file frontmatter for the canonical list)

Each `docs/issues/NN-*.md` file has a `satisfies:` block in frontmatter. Bulk view:

| Issue | REQ-IDs claimed |
|---|---|
| 01-auth-jwt | REQ-FS-AUTH-001..004 |
| 02-rbac-org-model | REQ-FS-MODELS-001..004, REQ-FS-RBAC-001..004 |
| 03-task-crud-rbac | REQ-FS-MODELS-005, REQ-FS-API-001..004 |
| 04-audit-log | REQ-FS-RBAC-005, REQ-FS-API-005 |
| 05-angular-login-dashboard | REQ-FS-FE-001..009 (DnD + responsive promoted from "polish" to required) |
| 06-rag-embedding-pipeline | REQ-AI-RAG-005..009, REQ-AI-LIB-001..004, REQ-AI-RBAC-005 |
| 07-rag-chat-rbac | REQ-AI-RAG-001..002, REQ-AI-RAG-010..011, REQ-AI-ENDPOINT-001..002, REQ-AI-RBAC-001..004, REQ-AI-EVAL-M1-001..003 |
| 08-chat-panel-streaming-sources | REQ-AI-FE-001..006, REQ-AI-EVAL-M1-004 |
| 09-semantic-task-search | REQ-AI-ADV-F-001..004 |
| 10-prompt-injection-guardrails | REQ-AI-ADV-H-001..007, REQ-AI-LIB-004 |
| 11-smart-categorization-auto-tagging | REQ-AI-ADV-D-001..008 |
| 12-readme-benchmarks-demo-polish | REQ-FS-README-*, REQ-AI-README-*, REQ-AI-BONUS-004..005, REQ-FS-VIDEO-*, REQ-AI-VIDEO-* |
| 13-standup-report (stretch) | REQ-AI-ADV-C-001..006 |
| 14-create-task-intent-confirmation (PROMOTED to required) | REQ-AI-EVAL-M1-005, REQ-AI-LIB-003, REQ-AI-ADV-A-001..005 |

## Strict deviations identified during Phase 11 audit — status

| # | REQ-ID(s) | PDF says | Initial deviation | Fix | Current status |
|---|---|---|---|---|---|
| 1 | REQ-FS-TEST-003 | "Frontend — Use Jest or Karma" | NX 22 default vitest-angular | Generated jest config + jest-preset-angular zoneless setup; `nx test dashboard` passes | **compliant** |
| 2 | REQ-AI-FE-003 | "Streaming token display ... (SSE or WebSocket)" | Plan said NDJSON | SSE wire format (`text/event-stream` + `data:\n\n`) consumed via `fetch` + `ReadableStream` | **compliant** |
| 3 | REQ-AI-EVAL-M1-005 | "Task creation via chat (intent detection + API call) — 10%" | Issue 14 was stretch | Conversational create/update/delete shipped with explicit confirmation cards and backend confirm endpoints | **compliant** |
| 4 | REQ-AI-LIB-003 | "libs/ai/intents/" (one of 4 mandatory subdirs) | Only created if stretch 14 shipped | `libs/ai/src/intents/` implements create/update/delete/query classification and is covered by unit tests | **compliant** |
| 5 | REQ-FS-FE-003 | "Drag-and-drop for task reordering or status changes" (CORE feature, not bonus) | Plan slip-listed it | `TasksPageComponent` uses Angular CDK connected Kanban lanes; cross-lane drag persists task `status` through `TaskService.update`; same-lane ordering is intentionally not claimed because the model has no rank field | **compliant** |

## Minor in-wave items folded into specs

| # | REQ-ID(s) | Folded into |
|---|---|---|
| 6 | REQ-FS-FE-004 (responsive design) | issue 05 AC |
| 7 | REQ-AI-RAG-005 (composite text format) | issue 06 (verbatim block) |
| 8 | REQ-AI-ENDPOINT-002 (?limit=20&before=<cursor>) | issue 07 AC |
| 9 | REQ-AI-RAG-009 (Top-K 5–10) | issue 06 + issue 07 + RAG_TOP_K env var |
| 10 | REQ-AI-ENV-001..009 (PDF naming) | TECH_SPEC env var block (LLM_API_KEY, EMBEDDING_PROVIDER, EMBEDDING_API_KEY) |

| REQ-ID | Category | Priority | One-line summary | Status | Satisfied by | Notes |
|---|---|---|---|---|---|---|
| REQ-FS-STRUCT-001 | INFO | P0 | Secure Task Management System with RBAC in NX monorepo | compliant | coverage matrix | NX monorepo contains RBAC-secured NestJS API, Angular dashboard, shared data/auth/AI libraries, and evidence-mapped tests |
| REQ-FS-STRUCT-002 | MUST | P0 | Authorize access/modify by role and org hierarchy | compliant | 01-auth-jwt, 02-rbac-org-model, 03-task-crud-rbac | Global JWT + role guards, `getEffectiveOrgIds`, scoped task detail/list/update/delete, and assignee validation enforce role/org boundaries |
| REQ-FS-STRUCT-003 | INFO | P0 | ~8h budget, full completion not expected | compliant | README | README documents tradeoffs and future considerations for non-critical scope |
| REQ-FS-STRUCT-004 | SHOULD | P0 | Prioritize correctness, security, reasoning over polish | compliant | validation | Security-critical scoping, assignee validation, destructive confirmation, and traceability were prioritized over optional polish |
| REQ-FS-STRUCT-005 | MUST | P0 | Document tradeoffs and unfinished areas in README | compliant | 12-readme-benchmarks-demo-polish | README `Future Considerations` and `AI Trade-offs & Limitations` call out vector-store, JWT/session, prompt-injection, provider, cost, and scaling tradeoffs |
| REQ-FS-SUBMIT-001 | MUST | P0 | Repo name: firstinitial+lastname-uuid | external | submission | Must be verified when the hosted repo is named/submitted; not a source-code artifact |
| REQ-FS-SUBMIT-002 | INFO | P0 | Example: jdoe-uuid format | external | submission | Repo slug pattern is checked at hosted submission time |
| REQ-FS-STRUCT-006 | MUST | P0 | apps/api → NestJS backend | compliant | 01-auth-jwt..14-create-task-intent-confirmation | `apps/api` NestJS app owns auth, tasks, audit, chat, reports, categorization, embeddings |
| REQ-FS-STRUCT-007 | MUST | P0 | apps/dashboard → Angular frontend | compliant | 05-angular-login-dashboard, 08-chat-panel-streaming-sources | `apps/dashboard` Angular standalone app with Tailwind shell, tasks, chat, audit, insights |
| REQ-FS-STRUCT-008 | MUST | P0 | libs/data → shared TS interfaces and DTOs | compliant | 03-task-crud-rbac, 14-create-task-intent-confirmation | `libs/data/src/lib/*.types.ts` owns shared task/chat/auth/audit DTOs with validation specs |
| REQ-FS-STRUCT-009 | MUST | P0 | libs/auth → reusable RBAC logic and decorators | compliant | 01-auth-jwt, 02-rbac-org-model | `libs/auth` contains `@Roles`, `JwtAuthGuard`, `RolesGuard`, `getEffectiveOrgIds`, password helpers |
| REQ-FS-STRUCT-010 | MUST | P0 | Backend stack: NestJS + TypeORM + SQLite/PostgreSQL | compliant | 01-auth-jwt..04-audit-log | NestJS app uses TypeORM entities/repositories with SQLite `DB_PATH` default and documented PostgreSQL-compatible data model |
| REQ-FS-MODELS-001 | MUST | P0 | Data model: Users | compliant | 02-rbac-org-model | User entity (issue 01) exercised by seedIfEmpty in `apps/api/src/seed/seed.spec.ts` (3 seeded users covering all 3 roles) |
| REQ-FS-MODELS-002 | MUST | P0 | Data model: Organizations (2-level hierarchy) | compliant | 02-rbac-org-model | `Organization` entity in `apps/api/src/orgs/organization.entity.ts` with self-FK `parentOrgId`; OrgA + OrgA-child seeded; verified by `organization.entity.spec.ts` + `seed.spec.ts` |
| REQ-FS-MODELS-003 | MUST | P0 | Data model: Roles (Owner, Admin, Viewer) | compliant | 02-rbac-org-model | `Role` union in `libs/data/src/lib/role.types.ts` (single source of truth — see commit `3b503bb`); seed creates one user per role |
| REQ-FS-MODELS-004 | MUST | P0 | Data model: Permissions | compliant | 02-rbac-org-model | `Permission` type + `PERMISSIONS` + `ROLE_PERMISSIONS` map in `libs/data/src/lib/org.types.ts`; per-role coverage in `org.types.spec.ts`. Type-only by design (no DB table — TECH_SPEC data model omits `Permission`); issue 03 consumes the map |
| REQ-FS-MODELS-005 | MUST | P0 | Data model: Tasks (resource) | compliant | 03-task-crud-rbac | `Task` entity in `apps/api/src/tasks/task.entity.ts` (id/title/description/category/priority/tags/estimatedEffort/status/assigneeId/orgId/createdById/createdAt/updatedAt; `simple-json` tags; `ix_tasks_org_id` index) — verified by `task.entity.spec.ts` (3 tests). Type surface in `libs/data/src/lib/task.types.ts` (`Task` interface, `TaskStatus`/`TaskPriority` enums, `CreateTaskDto`/`UpdateTaskDto`) — `task.types.spec.ts` (29 tests) |
| REQ-FS-RBAC-001 | MUST | P0 | Decorators and guards for access checks | compliant | 02-rbac-org-model | `@Roles(...)` decorator + `RolesGuard` in `libs/auth/src/lib/`; unit-tested in `roles.decorator.spec.ts` (4 tests) and `roles.guard.spec.ts` (8 tests); HTTP-integration covered in `apps/api/src/auth/__tests__/roles.guard.int.spec.ts` (8 tests) |
| REQ-FS-RBAC-002 | MUST | P0 | Enforce ownership and org-level access | compliant | 02-rbac-org-model, 03-task-crud-rbac | `RolesGuard` registered globally after `JwtAuthGuard`; task create/update/delete/detail use effective org scope and assignee validation; viewer foreign-org-assigned regression covered |
| REQ-FS-RBAC-003 | MUST | P0 | Role inheritance logic | compliant | 02-rbac-org-model | `getEffectiveOrgIds(user, OrgLookup)` in `libs/auth/src/lib/scope.helper.ts` — Owner of parent inherits child orgIds; Admin/Viewer scoped to own org. 6 tests in `scope.helper.spec.ts`. Production lookup: `apps/api/src/orgs/org-lookup.service.ts` + 3 tests |
| REQ-FS-RBAC-004 | MUST | P0 | Scope task visibility based on role | compliant | 02-rbac-org-model, 03-task-crud-rbac | `TaskService` list/detail/update/delete and report collection anchor Viewer scope to both `assigneeId = user.userId` and `orgId = user.orgId`; Owner/Admin use effective org scope |
| REQ-FS-RBAC-005 | MUST | P0 | Basic audit logging (console or file) | compliant | 04-audit-log | DB-backed `AuditLog` entity (`apps/api/src/audit/audit-log.entity.ts`) with indexed actorId/action/createdAt + nullable resourceType/resourceId + simple-json details. `DbAuditLogger` (`apps/api/src/audit/audit.service.ts`) replaces the Issue 01 `NoopAuditLogger` via the `AUDIT_LOGGER` token (binding moved into `AuditModule`; `AuthModule` re-exports it so existing consumers — `TasksModule` via `imports: [AuthModule]` — keep working without churn). Captures all 7 audit actions: login_succeeded/failed, task_created/updated/deleted, scope_check_denied (TaskService cross-org + RolesGuard role-only), llm_canary_flagged. Sanitizer strips password/passwordHash/token/authorization keys (case-insensitive) and truncates string values to 500 chars. PDF says "console or file" (MUST-floor); we exceed by going DB-backed so GET /audit-log can query/filter the trail. Verified by 40 tests in `apps/api/src/audit/*.spec.ts` + `__tests__/audit.int.spec.ts` + 25 tests in `libs/data/src/lib/audit.types.spec.ts` |
| REQ-FS-API-001 | MUST | P0 | POST /tasks creates task with permission check | compliant | 03-task-crud-rbac | `TaskController.create` `@Roles('Owner','Admin')`; orgId forced from caller; non-null assignee must exist in caller's allowed org scope or returns 403 `assignee_out_of_scope`; covered by task controller/service/integration specs |
| REQ-FS-API-002 | MUST | P0 | GET /tasks lists scoped to role and org | compliant | 03-task-crud-rbac | `TaskController.list` `@Roles('Owner','Admin','Viewer')`; Owner/Admin query effective org scope; Viewer query requires both `assigneeId = user.userId` and `orgId = user.orgId`; foreign-org-assigned regression covered |
| REQ-FS-API-003 | MUST | P0 | PUT /tasks/:id edits if permitted | compliant | 03-task-crud-rbac | `TaskController.update` `@Roles('Owner','Admin')`; scoped lookup blocks cross-org writes, validates assignee scope, and allows `assigneeId: null`; covered by `task.service.spec.ts`, controller spec, and task integration tests |
| REQ-FS-API-004 | MUST | P0 | DELETE /tasks/:id deletes if permitted | compliant | 03-task-crud-rbac | `TaskController.remove` `@Roles('Owner','Admin')` (PRD §F3 — Admin can DELETE within own org; cross-org blocked at the service); 204 on success; hard delete; `task_deleted` audit row carries taskId+orgId captured BEFORE `remove()`. HTTP integration: `tasks.int.spec.ts` DELETE cases (6 tests). Service-level: `task.service.spec.ts` remove() block (4 tests) |
| REQ-FS-API-005 | MUST | P0 | GET /audit-log Owner/Admin only | compliant | 04-audit-log | `AuditController.list` (`apps/api/src/audit/audit.controller.ts`) `@Roles('Owner','Admin')` → 200 with `{rows, total, limit, offset}` page; `DbAuditLogger.list` orders desc by createdAt and filters via `AuditLogQuery` (actorId, action, from/to, limit 1..200, offset >= 0). Viewer → 403 `{error:'forbidden', requiredRoles:['Owner','Admin']}`; missing bearer → 401 (JwtAuthGuard fires first). PUT/PATCH/DELETE `/audit-log/:id` → 405 `{error:'method_not_allowed', reason:'audit_log_is_append_only'}` so the audit trail cannot be tampered with via the API. Verified by 16 HTTP integration tests in `apps/api/src/audit/__tests__/audit.int.spec.ts` (4 row-emission + 7 filter/sort/pagination + 2 role gate + 3 append-only 405) + 5 service-level read-path tests in `apps/api/src/audit/audit.service.spec.ts` + 4 controller-level tests in `apps/api/src/audit/audit.controller.spec.ts` + DTO validation in `libs/data/src/lib/audit.types.spec.ts` (8 query-validation cases) |
| REQ-FS-AUTH-001 | MUST_NOT | P0 | Do not use mock authentication | compliant | 01-auth-jwt | bcrypt-hashed seeded users; AuthService.login authenticates against DB |
| REQ-FS-AUTH-002 | MUST | P0 | Real JWT-based authentication | compliant | 01-auth-jwt | `@nestjs/jwt` HS256 via JwtService; secret from env; no defaults |
| REQ-FS-AUTH-003 | MUST | P0 | Authenticate via login, attach token to all requests | compliant | 01-auth-jwt | `POST /auth/login` returns `{accessToken, expiresIn}`; passport-jwt extracts `Authorization: Bearer …` |
| REQ-FS-AUTH-004 | MUST | P0 | Token verification middleware/guards on all endpoints | compliant | 01-auth-jwt | `JwtAuthGuard` registered as `APP_GUARD`; `@Public()` is the sole opt-out |
| REQ-FS-FE-001 | MUST | P0 | Frontend stack: Angular + TailwindCSS | compliant | 05-angular-login-dashboard | Angular standalone components under `apps/dashboard/src/app`; Tailwind utility classes and responsive shell verified by dashboard tests |
| REQ-FS-FE-002 | MUST | P0 | Create, edit, delete tasks UI | compliant | 05-angular-login-dashboard | Task create form, edit modal, delete confirmation modal, and detail-page actions covered by `tasks-page`, `task-edit-modal`, `task-delete-confirm-modal`, and `task-detail-page` specs |
| REQ-FS-FE-003 | MUST | P0 | Sort, filter, categorize tasks | compliant | 05-angular-login-dashboard | Search/filter/category controls plus sort options (`updatedAt`, `createdAt`, priority, status, title) apply after filtering without mutating source array; categorization chips remain editable |
| REQ-FS-FE-004 | MUST | P0 | Drag-and-drop reorder/status changes | compliant | 05-angular-login-dashboard | `TasksPageComponent` renders Todo/In Progress/Done CDK drop-list lanes; cross-lane drag calls `TaskService.update(task.id, { status })` and only moves the card after API success. Same-lane custom ordering is not claimed because `Task` has no persistent rank/position field |
| REQ-FS-FE-005 | MUST | P0 | Fully responsive design (mobile to desktop) | compliant | 05-angular-login-dashboard | Mobile-first Tailwind classes, mobile shell/sidebar tests, detail-page overflow e2e, and responsive task/chat/modal layout coverage |
| REQ-FS-FE-006 | MUST | P0 | Login UI authenticates against backend | compliant | 05-angular-login-dashboard | `LoginComponent` calls `AuthService.login`; e2e helpers log in against API seed users |
| REQ-FS-FE-007 | MUST | P0 | Store JWT after login | compliant | 05-angular-login-dashboard | `AuthService` persists access token and claims for authenticated dashboard sessions; specs cover successful/failed login flows |
| REQ-FS-FE-008 | MUST | P0 | Attach JWT to all API requests | compliant | 05-angular-login-dashboard | `auth.interceptor.spec.ts` covers Authorization header attachment and 401 handling |
| REQ-FS-FE-009 | MUST | P0 | State management of your choice | compliant | 05-angular-login-dashboard | Angular signals/computed state manage task list/search/sort/modal/chat UI state; component specs cover state transitions |
| REQ-FS-BONUS-001 | MAY | P2 | Task completion visualization (bar chart) | deferred | bonus | Optional charting is not shipped; focus stayed on CRUD/RBAC/RAG/security closure |
| REQ-FS-BONUS-002 | MAY | P2 | Dark/light mode toggle | compliant | dashboard dark-mode implementation | `ThemeService` applies `html.dark`, follows system preference on first visit, persists manual choice as `tv_theme`, and exposes toggles on login + authenticated topbar. Covered by dashboard unit specs and `apps/dashboard-e2e/src/theme.spec.ts` |
| REQ-FS-BONUS-003 | MAY | P2 | Keyboard shortcuts for task actions | deferred | bonus | Optional keyboard shortcut layer is not shipped |
| REQ-FS-TEST-001 | MUST | P0 | Backend tests with Jest | compliant | 01-auth-jwt..14-create-task-intent-confirmation | API/data/auth/ai Jest suites run through Nx; targeted `npx nx test api --skip-nx-cache --runInBand` passed |
| REQ-FS-TEST-002 | MUST | P0 | Test RBAC, auth, and API endpoints | compliant | 01-auth-jwt..04-audit-log | Auth/RBAC/task/audit/chat/report controller, service, and integration specs cover positive and negative scope paths |
| REQ-FS-TEST-003 | MUST | P0 | Frontend tests with Jest or Karma | compliant | 05-angular-login-dashboard | Dashboard uses Jest + `jest-preset-angular`; `npx nx test dashboard --skip-nx-cache --runInBand` passed |
| REQ-FS-TEST-004 | MUST | P0 | Test components and state management | compliant | 05-angular-login-dashboard | Dashboard specs cover login, interceptor, task list/edit/delete/detail/sort, chat streaming/sources/confirmations, audit, responsive shell |
| REQ-FS-README-001 | MUST | P0 | Setup: how to run backend and frontend | compliant | 12-readme-benchmarks-demo-polish | README `Setup` includes install, env, `npx nx serve api`, `npx nx serve dashboard`, test/bench commands |
| REQ-FS-README-002 | MUST | P0 | Setup: .env config (JWT secrets, DB) | compliant | 12-readme-benchmarks-demo-polish | `.env.example` plus README env table document `JWT_SECRET`, `JWT_EXPIRES_IN`, `DB_PATH`, LLM/vector vars |
| REQ-FS-README-003 | MUST | P0 | Architecture: NX monorepo layout and rationale | compliant | 12-readme-benchmarks-demo-polish | README Architecture documents `apps/api`, `apps/dashboard`, `libs/data`, `libs/auth`, `libs/ai` and design rationale |
| REQ-FS-README-004 | MUST | P0 | Architecture: shared libraries and modules | compliant | 12-readme-benchmarks-demo-polish | README Layered design documents shared library ownership and boundaries |
| REQ-FS-README-005 | MUST | P0 | Data Model: schema description | compliant | 12-readme-benchmarks-demo-polish | README Data Model describes Organization/User/Task/AuditLog/ChatMessage/TaskEmbedding/LlmInteraction |
| REQ-FS-README-006 | MUST | P0 | Data Model: ERD or diagram | compliant | 12-readme-benchmarks-demo-polish | README includes Mermaid ERD; `docs/ERD.md/.mmd/.svg` provide companion artifacts |
| REQ-FS-README-007 | MUST | P0 | Access Control: role/permission/org hierarchy | compliant | 12-readme-benchmarks-demo-polish | README Access Control includes role-action matrix and two-level org explanation |
| REQ-FS-README-008 | MUST | P0 | Access Control: JWT and RBAC integration | compliant | 12-readme-benchmarks-demo-polish | README documents bearer JWT payload, global guards, password hashing, expiry handling |
| REQ-FS-README-009 | MUST | P0 | API Documentation: endpoint list | compliant | 12-readme-benchmarks-demo-polish | README API section lists auth, tasks/detail/search, categorize, chat/intent/confirm, audit endpoints |
| REQ-FS-README-010 | MUST | P0 | API Documentation: sample requests/responses | compliant | 12-readme-benchmarks-demo-polish | README curl examples include expected response shapes and error semantics |
| REQ-FS-README-011 | MUST | P0 | Future: advanced role delegation | compliant | 12-readme-benchmarks-demo-polish | README Future Considerations includes delegated project-level permissions and approval-chain follow-up |
| REQ-FS-README-012 | MUST | P0 | Future: production-ready security (refresh, CSRF, cache) | compliant | 12-readme-benchmarks-demo-polish | README Future Considerations documents refresh-token rotation, token/session versioning, CSRF for cookie transport, revocation |
| REQ-FS-README-013 | MUST | P0 | Future: efficient scaling of permission checks | compliant | 12-readme-benchmarks-demo-polish | README Future Considerations documents effective-scope caching keyed by user/role/org-tree version |
| REQ-FS-VIDEO-001 | INFO | P0 | Video walks through solution, decisions, tradeoffs | external | docs/video-script.md | Script walks architecture, RBAC, CRUD, RAG, guardrails, and tradeoffs; final video is outside git |
| REQ-FS-VIDEO-002 | MUST | P0 | Video length: up to 10 minutes | external | docs/video-script.md | Script targets 9:30 with 10:00 hard cap; actual recording length is a human submission artifact |
| REQ-FS-VIDEO-003 | MUST | P0 | Video format: mp4 preferred or common formats | external | docs/video-script.md | Recording/export format is outside repo; script is ready for MP4/common-format capture |
| REQ-FS-VIDEO-004 | MUST | P0 | Video file size: up to 300 MB | external | docs/video-script.md | File-size check occurs after recording/export, outside repo |
| REQ-FS-VIDEO-005 | INFO | P0 | No editing required, focus on clarity | external | docs/video-script.md | Script is designed for a clear single-take walkthrough |
| REQ-FS-VIDEO-006 | MUST | P0 | Shared link: anyone with link can view | external | docs/video-script.md | Link permissions are verified during portal submission, outside repo |
| REQ-FS-EVAL-001 | INFO | P0 | Eval: secure and correct RBAC | compliant | 01-auth-jwt..04-audit-log | Role/org/assignee scoping and negative regressions are covered by backend tests |
| REQ-FS-EVAL-002 | INFO | P0 | Eval: JWT-based authentication | compliant | 01-auth-jwt | Real bcrypt-backed login and JWT guard coverage are mapped above |
| REQ-FS-EVAL-003 | INFO | P0 | Eval: clean modular NX architecture | compliant | README | README and matrix map API/dashboard/shared libraries to NX boundaries |
| REQ-FS-EVAL-004 | INFO | P0 | Eval: code clarity, structure, maintainability | compliant | validation | Feature work follows existing service/controller/component/test patterns and preserves module boundaries |
| REQ-FS-EVAL-005 | INFO | P0 | Eval: responsive and intuitive UI | compliant | 05-angular-login-dashboard | Responsive shell, task list/modal/detail, chat, and source cards have component/e2e coverage |
| REQ-FS-EVAL-006 | INFO | P0 | Eval: test coverage | compliant | validation | Backend, AI, data, dashboard, and e2e targeted suites are part of final validation |
| REQ-FS-EVAL-007 | INFO | P0 | Eval: documentation quality | compliant | README, docs/video-script.md, coverage matrix | README, video script, ERD, benchmarks, and matrix provide delivery evidence |
| REQ-FS-EVAL-008 | INFO | P2 | Eval bonus: elegant UI/UX or advanced features | compliant | 08-chat-panel-streaming-sources, 09-smart-categorization, 10-semantic-search | Advanced AI features and responsive dashboard polish exceed the base floor |
| REQ-FS-SUBMIT-003 | MUST | P0 | Submit via official portal Google Form | external | submission | Manual portal action after repo/video packaging |
| REQ-FS-SUBMIT-004 | INFO | P0 | Portal ensures tracking to hiring team | external | submission | Portal tracking is verified after manual submission |
| REQ-AI-RAG-001 | INFO | P1 | Addendum extends base challenge with AI | compliant | coverage matrix | AI addendum rows are mapped across RAG, chat, advanced features, env, README, and video/script evidence |
| REQ-AI-RAG-002 | MUST | P1 | RAG Chat required + at least two advanced features | compliant | 07-rag-chat-rbac, 09-semantic-task-search, 10-prompt-injection-guardrails, 11-smart-categorization-auto-tagging, 14-create-task-intent-confirmation | RAG chat shipped plus semantic search, smart categorization, guardrails, standup, and conversational CRUD |
| REQ-AI-RAG-003 | MUST | P1 | Conversational interface with grounded citation answers | compliant | 07-rag-chat-rbac, 08-chat-panel-streaming-sources | `/chat/ask` returns grounded answers with source refs; dashboard streams answers and renders source cards |
| REQ-AI-RAG-004 | INFO | P1 | Architecture: Angular UI to NestJS RAG to vector store/LLM | compliant | README | README Mermaid diagram and AI Architecture section show Angular chat to NestJS RAG to vector store and LLM |
| REQ-AI-RAG-005 | MUST | P1 | Generate embedding from composite text on task CRUD | compliant | 06-rag-embedding-pipeline | `TaskService.create/update/delete` calls embedding index/unindex paths; composite text builder folds title/description/category/status/tags/activity/assignee context |
| REQ-AI-RAG-006 | MUST | P1 | Store vector with task ID, org ID, role metadata | compliant | 06-rag-embedding-pipeline | `EmbeddingRecord` and `TaskEmbedding` persist taskId/orgId/assigneeId/role/vector metadata |
| REQ-AI-RAG-007 | MUST | P1 | Embed query with same model as tasks | compliant | 06-rag-embedding-pipeline, 07-rag-chat-rbac | Query embedding and task indexing both route through `LlmClient.embed` and the configured embedding model |
| REQ-AI-RAG-008 | MUST | P1 | Filter vector store by orgId+role before search | compliant | 06-rag-embedding-pipeline, 07-rag-chat-rbac | `EmbeddingStore.searchByVector` accepts `EmbeddingScope`; Viewer also filters by assignee before cosine sort |
| REQ-AI-RAG-009 | MUST | P1 | Top 5–10 most semantically similar tasks | compliant | 06-rag-embedding-pipeline, 07-rag-chat-rbac | `RAG_TOP_K` defaults to 5 and clamps to 5..10; chat/search hydrate top-scored matches |
| REQ-AI-RAG-010 | MAY | P2 | Re-ranking with cross-encoder/keyword overlap | deferred | optional RAG enhancement | Current retrieval uses cosine top-K plus DB hydration; cross-encoder/keyword re-ranking is deferred |
| REQ-AI-RAG-011 | MUST | P1 | Augmented prompt with SYSTEM/CONTEXT/USER template | compliant | 07-rag-chat-rbac | `rag-system.prompt.ts`, `guardrails.prompt.ts`, `buildContextBlock`, and `buildUserMessageBlock` implement separated system/context/user prompt assembly |
| REQ-AI-RAG-012 | INFO | P1 | Example conversation: team accomplishments | compliant | 07-rag-chat-rbac, 13-standup-report | RAG answer and standup report flows cover team accomplishment summaries from scoped tasks |
| REQ-AI-RAG-013 | INFO | P1 | Example conversation: create task via chat | compliant | 14-create-task-intent-confirmation | Conversational create flow extracts a task draft and confirms before mutation |
| REQ-AI-RAG-014 | INFO | P1 | Example conversation: API refactor blockers | compliant | 10-semantic-search, 07-rag-chat-rbac | Semantic retrieval and grounded chat answer blocker-style task queries with source cards |
| REQ-AI-ENDPOINT-001 | MUST | P1 | POST /chat/ask with JWT, message, sources response | compliant | 07-rag-chat-rbac | `ChatController.ask` is JWT protected, supports JSON/SSE, and returns answer + source refs; integration/unit tests cover scoped sources |
| REQ-AI-ENDPOINT-002 | MUST | P1 | GET /chat/history paginated chat messages | compliant | 07-rag-chat-rbac | `/chat/history` returns the caller's persisted messages with limit/cursor semantics; history scoping regression covered |
| REQ-AI-FE-001 | MUST | P1 | Slide-out or embedded chat panel in Angular | compliant | 08-chat-panel-streaming-sources | `ChatPanelShellComponent` provides slide-out chat in dashboard shell |
| REQ-AI-FE-002 | MUST | P1 | Message input with send button and Enter-to-submit | compliant | 08-chat-panel-streaming-sources | Chat panel specs cover input submission and UI state |
| REQ-AI-FE-003 | MUST | P1 | Streaming token display via SSE or WebSocket | compliant | 08-chat-panel-streaming-sources | Dashboard `ChatService` consumes SSE `data:` frames via `fetch` + `ReadableStream`; component specs cover streaming updates |
| REQ-AI-FE-004 | MUST | P1 | Source cards beneath answers, click to navigate | compliant | 08-chat-panel-streaming-sources | `SourceCardComponent` renders title/snippet/optional score and navigates to real `/tasks/:id` detail; e2e covers click-through |
| REQ-AI-FE-005 | MUST | P1 | Conversation memory of last 5 exchanges | compliant | 08-chat-panel-streaming-sources | Chat service/panel forwards bounded conversation history; README documents last-5-pair cap |
| REQ-AI-FE-006 | MUST | P1 | Suggested starter prompt chips | compliant | 08-chat-panel-streaming-sources | Chat panel initial state renders starter prompt chips and tests cover click-to-send |
| REQ-AI-RBAC-001 | MUST | P1 | RAG enforces same RBAC as REST API | compliant | 07-rag-chat-rbac | RAG receives server-derived scope only; vector prefilter and DB hydration re-filter mirror REST task visibility |
| REQ-AI-RBAC-002 | MUST | P1 | Viewers limited to assigned/org-visibility tasks | compliant | 07-rag-chat-rbac, 03-task-crud-rbac | Viewer RAG/search/report/task reads require own org plus own assignee; foreign-org assigned regression covered |
| REQ-AI-RBAC-003 | MUST | P1 | Admins query all tasks within org | compliant | 07-rag-chat-rbac | Admin scope is own org via `getEffectiveOrgIds`; RAG/search use same scope |
| REQ-AI-RBAC-004 | MUST | P1 | Owners query across child organizations | compliant | 07-rag-chat-rbac | Owner scope includes parent plus child orgs via `OrgLookupService`; retrieval uses that effective org set |
| REQ-AI-RBAC-005 | MUST | P1 | Vector queries filter orgId+role; never trust LLM | compliant | 06-rag-embedding-pipeline, 07-rag-chat-rbac | README and tests document RBAC filter before cosine; prompt is defense-in-depth, not the security boundary |
| REQ-AI-EVAL-M1-001 | INFO | P1 | M1 eval: RBAC-scoped retrieval (30%) | compliant | 07-rag-chat-rbac | Retrieval prefilters vectors by server-derived scope and rehydrates through DB-side task visibility checks |
| REQ-AI-EVAL-M1-002 | INFO | P1 | M1 eval: answer quality and grounding (25%) | compliant | 07-rag-chat-rbac | RAG prompt requires grounded answers; source cards expose the cited tasks and tests cover source hydration |
| REQ-AI-EVAL-M1-003 | INFO | P1 | M1 eval: embedding pipeline auto-index (20%) | compliant | 06-rag-embedding-pipeline | Task create/update/delete maintain embedding records; embedding/vector specs cover indexing and delete cleanup |
| REQ-AI-EVAL-M1-004 | INFO | P1 | M1 eval: chat UX streaming/sources (15%) | compliant | 08-chat-panel-streaming-sources | Dashboard streams SSE tokens, persists history, renders source cards, and navigates to `/tasks/:id` |
| REQ-AI-EVAL-M1-005 | INFO | P1 | M1 eval: task creation via chat (10%) | compliant | 14-create-task-intent-confirmation | Chat create/update/delete intents use explicit confirmation cards and backend confirm endpoints |
| REQ-AI-ADV-A-001 | MAY | P1 | Feature A: conversational task CRUD via NL | compliant | 14-create-task-intent-confirmation | Chat supports create, update, delete, and query intents with dashboard confirmation cards |
| REQ-AI-ADV-A-002 | MAY | P1 | Feature A: classify intents (query/create/update/delete) | compliant | 14-create-task-intent-confirmation | `ChatIntentType` and AI prompt schema now cover `create_task`, `update_task`, `delete_task`, and `query` |
| REQ-AI-ADV-A-003 | MAY | P1 | Feature A: extract structured params for mutations | compliant | 14-create-task-intent-confirmation | `create_task` extracts a `CreateTaskDto`; `update_task` extracts `{ taskId, changes }`; `delete_task` extracts `{ taskId }` |
| REQ-AI-ADV-A-004 | MAY | P1 | Feature A: confirm destructive actions before execute | compliant | 14-create-task-intent-confirmation | `POST /chat/confirm-update` and `/chat/confirm-delete` require `confirmation: true`; guardrail tests cover destructive confirmation |
| REQ-AI-ADV-A-005 | MAY | P1 | Feature A: call REST API internally, return conversational | compliant | 14-create-task-intent-confirmation | Confirm endpoints call `TaskService` permission checks and return user-facing confirmed task results |
| REQ-AI-ADV-A-006 | INFO | P1 | Feature A: implementation hint LLM tool calling | deviation | 14-create-task-intent-confirmation | Deliberately uses provider-portable schema-constrained JSON plus REST confirm endpoints instead of provider-specific tool calling |
| REQ-AI-ADV-A-007 | INFO | P1 | Feature A: example create_task with recurrence | deferred | optional example | Recurrence is not in the task model; conversational CRUD is complete for the shipped task fields |
| REQ-AI-ADV-B-001 | MAY | P1 | Feature B: dedupe via cosine similarity threshold | deferred | optional Feature B | Not selected for this assessment pass; semantic search uses cosine similarity but duplicate prevention UI/workflow is not shipped |
| REQ-AI-ADV-B-002 | MAY | P1 | Feature B: show duplicates with similarity scores | deferred | optional Feature B | Not selected; source cards and semantic search show scores where available, not duplicate candidates |
| REQ-AI-ADV-B-003 | MAY | P1 | Feature B: merge/skip/create-anyway options | deferred | optional Feature B | Duplicate resolution workflow is intentionally deferred |
| REQ-AI-ADV-B-004 | MAY | P1 | Feature B: log dedupe events for audit | deferred | optional Feature B | No dedupe events are emitted because the dedupe workflow is not shipped |
| REQ-AI-ADV-C-001 | MAY | P1 | Feature C: /reports/standup endpoint | compliant | 13-standup-report | `GET /reports/standup` implemented in `ReportsController` and covered by report integration specs |
| REQ-AI-ADV-C-002 | MAY | P1 | Feature C: retrieve last 24h tasks scoped by RBAC | compliant | 13-standup-report | Report collection filters last-24h tasks through Owner/Admin/Viewer org and assignee scope; foreign-org viewer regression covered |
| REQ-AI-ADV-C-003 | MAY | P1 | Feature C: group by status change | compliant | 13-standup-report | `StandupService` groups scoped tasks into completed, in-progress, and blocked/pending buckets |
| REQ-AI-ADV-C-004 | MAY | P1 | Feature C: LLM with structured standup prompt | compliant | 13-standup-report | Standup prompt sends bounded task summaries and tests assert versioned prompt behavior |
| REQ-AI-ADV-C-005 | MAY | P1 | Feature C: return markdown or render in dashboard | compliant | 13-standup-report | API returns markdown and dashboard `InsightsCard` renders the report |
| REQ-AI-ADV-C-006 | MAY | P2 | Feature C bonus: schedule cron, deliver via notify | deferred | bonus | Scheduled delivery is a future consideration; manual endpoint/dashboard rendering is shipped |
| REQ-AI-ADV-D-001 | MAY | P1 | Feature D: LLM suggests categorization on create | compliant | 09-smart-categorization | `POST /categorize` suggests task metadata during create flow |
| REQ-AI-ADV-D-002 | MAY | P1 | Feature D: suggest Category | compliant | 09-smart-categorization | Categorization response includes editable `category` suggestion |
| REQ-AI-ADV-D-003 | MAY | P1 | Feature D: suggest Priority | compliant | 09-smart-categorization | Categorization response includes editable `priority` suggestion |
| REQ-AI-ADV-D-004 | MAY | P1 | Feature D: suggest Tags | compliant | 09-smart-categorization | Categorization response includes editable `tags` suggestion |
| REQ-AI-ADV-D-005 | MAY | P1 | Feature D: suggest Estimated effort | compliant | 09-smart-categorization | Categorization response includes editable `estimatedEffort` suggestion |
| REQ-AI-ADV-D-006 | MAY | P1 | Feature D: few-shot examples from past tasks | deferred | optional Feature D | Shipped categorization uses versioned prompt/stub heuristics; few-shot retrieval from historical tasks is deferred |
| REQ-AI-ADV-D-007 | MAY | P1 | Feature D: editable chips for confirm/override | compliant | 09-smart-categorization | Dashboard create form renders category, priority, tag, and effort suggestions as editable controls before submit |
| REQ-AI-ADV-D-008 | MAY | P1 | Feature D: track acceptance rate metric | partial | 09-smart-categorization | `task_categorize_suggested` audit rows make acceptance reconstructable, but no computed acceptance-rate dashboard is shipped |
| REQ-AI-ADV-E-001 | MAY | P1 | Feature E: anomaly detection insights | deferred | optional Feature E | Not selected; standup summaries and audit/search telemetry shipped instead |
| REQ-AI-ADV-E-002 | INFO | P1 | Feature E: example daily completion drop | deferred | optional example | Anomaly examples documented as future insight candidates, not implemented |
| REQ-AI-ADV-E-003 | INFO | P1 | Feature E: example long-stuck In Progress | deferred | optional example | Anomaly examples documented as future insight candidates, not implemented |
| REQ-AI-ADV-E-004 | INFO | P1 | Feature E: example throughput drop | deferred | optional example | Anomaly examples documented as future insight candidates, not implemented |
| REQ-AI-ADV-E-005 | MAY | P1 | Feature E: rule-based heuristics option | deferred | optional Feature E | Rule-based anomaly heuristics are deferred |
| REQ-AI-ADV-E-006 | MAY | P1 | Feature E: LLM-narrated insights option | deferred | optional Feature E | LLM-narrated anomaly insights are deferred |
| REQ-AI-ADV-E-007 | MAY | P1 | Feature E: hybrid rules+LLM option | deferred | optional Feature E | Hybrid anomaly insights are deferred |
| REQ-AI-ADV-E-008 | MAY | P1 | Feature E: /insights endpoint and dashboard card | deferred | optional Feature E | Dashboard insight card renders standup report rather than anomaly detection |
| REQ-AI-ADV-F-001 | MAY | P1 | Feature F: semantic task search | compliant | 10-semantic-search | `GET /tasks/search` supports semantic mode using embeddings/vector retrieval |
| REQ-AI-ADV-F-002 | MAY | P1 | Feature F: example "things related to authentication" | compliant | 10-semantic-search | Search integration specs cover natural-language semantic query behavior |
| REQ-AI-ADV-F-003 | MAY | P1 | Feature F: keyword/semantic mode toggle | compliant | 10-semantic-search | API and dashboard expose keyword/semantic modes and tests cover mode switching |
| REQ-AI-ADV-F-004 | MAY | P1 | Feature F: show similarity scores | compliant | 10-semantic-search | Search results and source-card model expose optional similarity score |
| REQ-AI-ADV-G-001 | MAY | P1 | Feature G: multi-modal task input | deferred | optional Feature G | Multimodal input is outside the selected scope for this delivery |
| REQ-AI-ADV-G-002 | MAY | P1 | Feature G: Voice via Web Speech API | deferred | optional Feature G | Voice input is deferred |
| REQ-AI-ADV-G-003 | MAY | P1 | Feature G: Image/Screenshot via vision LLM | deferred | optional Feature G | Vision input is deferred |
| REQ-AI-ADV-G-004 | MAY | P1 | Feature G: Document/PDF parses to draft tasks | deferred | optional Feature G | Document ingestion is deferred |
| REQ-AI-ADV-H-001 | MAY | P1 | Feature H: prompt injection defenses | compliant | 11-guardrails-audit | Guardrail service sanitizes prompt injection patterns before LLM calls |
| REQ-AI-ADV-H-002 | MAY | P1 | Feature H: input sanitization | compliant | 11-guardrails-audit | Input sanitizer redacts known jailbreak phrases and canary-like content |
| REQ-AI-ADV-H-003 | MAY | P1 | Feature H: output validation against schema | compliant | 11-guardrails-audit | LLM intent and prompt outputs are schema-validated with safe fallback paths |
| REQ-AI-ADV-H-004 | MAY | P1 | Feature H: canary tokens in system prompt | compliant | 11-guardrails-audit | Canary token is configurable and canary leak detection emits audit rows |
| REQ-AI-ADV-H-005 | MAY | P1 | Feature H: rate limiting /chat/ask | compliant | 11-guardrails-audit | Chat controller is throttled with `MAX_CHAT_REQUESTS_PER_MINUTE` configuration |
| REQ-AI-ADV-H-006 | MAY | P1 | Feature H: log all LLM interactions for audit | compliant | 11-guardrails-audit | LLM interactions log bounded/redacted summaries, model, latency, and guardrail verdicts |
| REQ-AI-ADV-H-007 | MAY | P1 | Feature H: test suite of injection attempts | compliant | 11-guardrails-audit | `guardrails.adversarial.spec.ts` covers prompt injection, canary, schema, rate-limit, and destructive-action guardrails |
| REQ-AI-ADV-I-001 | MAY | P2 | Feature I: fine-tune small model (stretch) | deferred | optional Feature I | Fine-tuning is explicitly deferred as stretch scope |
| REQ-AI-ADV-I-002 | MAY | P2 | Feature I: improve category prediction | deferred | optional Feature I | Current categorization uses prompt/stub suggestions; fine-tuned improvements are deferred |
| REQ-AI-ADV-I-003 | MAY | P2 | Feature I: improve effort estimation | deferred | optional Feature I | Fine-tuned effort estimation is deferred |
| REQ-AI-ADV-I-004 | MAY | P2 | Feature I: improve priority assignment | deferred | optional Feature I | Fine-tuned priority assignment is deferred |
| REQ-AI-ADV-I-005 | MAY | P2 | Feature I: training script + eval metrics deliverable | deferred | optional Feature I | No fine-tuning training artifact is shipped |
| REQ-AI-ADV-J-001 | MAY | P1 | Feature J: lightweight agent loop multi-step plans | deferred | optional Feature J | No general multi-step autonomous agent loop is shipped; conversational CRUD is bounded and confirmation-based |
| REQ-AI-ADV-J-002 | INFO | P1 | Feature J: example Q3 launch agent plan | deferred | optional example | Example plan is not part of the shipped product scope |
| REQ-AI-ADV-J-003 | MAY | P1 | Feature J: plan-then-execute pattern | deferred | optional Feature J | Plan-then-execute agent behavior is deferred |
| REQ-AI-ADV-J-004 | MAY | P1 | Feature J: agent respects RBAC | deferred | optional Feature J | No general agent loop; shipped chat mutations still reuse REST RBAC checks |
| REQ-AI-ADV-J-005 | MAY | P1 | Feature J: confirm all actions before commit | partial | 14-create-task-intent-confirmation | Chat create/update/delete mutations require confirmation, but a broader agent-loop action model is not shipped |
| REQ-AI-STACK-001 | SHOULD | P1 | Vector store options: pgvector/Chroma/Qdrant/Pinecone | compliant | README | README documents the vector-store seam and production swap path; current implementation ships in-memory for local assessment |
| REQ-AI-STACK-002 | SHOULD | P1 | Embedding model options listed | compliant | README, .env.example | README and `.env.example` list embedding provider/model/dimensions configuration |
| REQ-AI-STACK-003 | SHOULD | P1 | LLM options: Claude/GPT-4o/Ollama | partial | README | Provider seam is documented; OpenAI-compatible implementation is shipped, other adapters remain future work |
| REQ-AI-STACK-004 | SHOULD | P1 | Streaming via SSE NestJS to Angular | compliant | 08-chat-panel-streaming-sources | `/chat/ask` streams SSE and Angular consumes `ReadableStream` token frames |
| REQ-AI-STACK-005 | SHOULD | P1 | Speech-to-text via Web Speech API or Whisper | deferred | optional stack | Speech-to-text belongs to deferred Feature G multimodal scope |
| REQ-AI-STACK-006 | SHOULD | P1 | Scheduling via @nestjs/schedule | deferred | optional stack | Scheduling belongs to deferred standup notification bonus scope |
| REQ-AI-LIB-001 | MUST | P1 | libs/ai/embeddings — embedding & vector client | compliant | 06-rag-embedding-pipeline | `libs/ai/src/embeddings` and vector-store abstractions are implemented and unit-tested |
| REQ-AI-LIB-002 | MUST | P1 | libs/ai/rag — retrieval, prompts, LLM client | compliant | 06-rag-embedding-pipeline, 07-rag-chat-rbac | `libs/ai/src/rag`, versioned prompts, and LLM clients back `/chat/ask` |
| REQ-AI-LIB-003 | MUST | P1 | libs/ai/intents — intent & param extraction | compliant | 14-create-task-intent-confirmation | `libs/ai/src/intents` extracts create/update/delete/query drafts with schema validation |
| REQ-AI-LIB-004 | MUST | P1 | libs/ai/guardrails — sanitization & canary checks | compliant | 11-guardrails-audit | `libs/ai/src/guardrails` implements sanitization, canary checks, and verdict metadata |
| REQ-AI-ENV-001 | MUST | P1 | env: LLM_PROVIDER | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-002 | MUST | P1 | env: LLM_API_KEY | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-003 | MUST | P1 | env: LLM_MODEL | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-004 | MUST | P1 | env: EMBEDDING_PROVIDER | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-005 | MUST | P1 | env: EMBEDDING_API_KEY | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-006 | MUST | P1 | env: EMBEDDING_MODEL | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-007 | MUST | P1 | env: EMBEDDING_DIMENSIONS | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-008 | MUST | P1 | env: VECTOR_STORE | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-009 | MUST | P1 | env: VECTOR_STORE_URL | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-010 | SHOULD | P1 | env: CHROMA_URL | compliant | .env.example, README | Listed as conditional Chroma configuration while default vector store remains in-memory |
| REQ-AI-ENV-011 | MUST | P1 | env: MAX_CHAT_REQUESTS_PER_MINUTE | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-ENV-012 | MUST | P1 | env: LOG_LLM_INTERACTIONS | compliant | .env.example, README | Listed in `.env.example` and README environment table with bounded/redacted logging semantics |
| REQ-AI-ENV-013 | MUST | P1 | env: CANARY_TOKEN | compliant | .env.example, README | Listed in `.env.example` and README environment table |
| REQ-AI-EVAL-OVERALL-001 | INFO | P0 | Overall eval: base challenge 50% | compliant | coverage matrix | P0 CRUD/RBAC/API/frontend/docs rows are mapped with evidence and validation commands |
| REQ-AI-EVAL-OVERALL-002 | INFO | P1 | Overall eval: RAG Chat 25% | compliant | coverage matrix | RAG pipeline, chat endpoints, FE streaming/source cards, and RBAC rows are mapped with evidence |
| REQ-AI-EVAL-OVERALL-003 | INFO | P1 | Overall eval: advanced AI features 15% | compliant | coverage matrix | Shipped features A, C, D, F, and H are marked with evidence; unshipped optional features are explicitly deferred |
| REQ-AI-EVAL-OVERALL-004 | INFO | P1 | Overall eval: documentation 10% | compliant | README, docs/video-script.md | README, demo script, matrix, benchmarks, and prompt docs cover the documentation rubric |
| REQ-AI-BONUS-001 | MAY | P2 | Bonus: streaming responses with token rendering | compliant | 08-chat-panel-streaming-sources | SSE token rendering is implemented in dashboard chat |
| REQ-AI-BONUS-002 | MAY | P2 | Bonus: version-controlled prompts | compliant | 06-rag-embedding-pipeline, 11-guardrails-audit | Prompt files live under `libs/ai/src/prompts` with tests and README registry links |
| REQ-AI-BONUS-003 | MAY | P2 | Bonus: guardrails test suite with adversarial examples | compliant | 11-guardrails-audit | Adversarial guardrail suite covers injection, canary, schema, rate-limit, and destructive-action cases |
| REQ-AI-BONUS-004 | MAY | P2 | Bonus: performance benchmarks | compliant | 12-readme-benchmarks-demo-polish | `scripts/bench-ai.mjs`, `docs/benchmarks.md`, and `validate:bench` cover benchmark evidence |
| REQ-AI-BONUS-005 | MAY | P2 | Bonus: demo video/walkthrough of AI features | external | docs/video-script.md | Script is updated; final recorded/shared video evidence remains outside git |
| REQ-AI-README-001 | MUST | P1 | README must include AI sections | compliant | README | README contains AI Architecture, RBAC in the AI Layer, Prompt Engineering, Performance, and AI tradeoff sections |
| REQ-AI-README-002 | MUST | P1 | README: RAG pipeline diagram end-to-end | compliant | README | README includes Mermaid RAG pipeline diagram |
| REQ-AI-README-003 | MUST | P1 | README: how embeddings are generated and indexed | compliant | README | README describes task embedding generation, indexing, and cleanup |
| REQ-AI-README-004 | MUST | P1 | README: prompt templates used and why | compliant | README | Prompt Engineering section explains RAG, guardrail, categorization, and task CRUD prompts |
| REQ-AI-README-005 | MUST | P1 | README: vector store schema fields | compliant | README | Vector Store Schema section lists record fields and metadata |
| REQ-AI-README-006 | MUST | P1 | README: index config and similarity metric | compliant | README | README documents cosine similarity and local in-memory vector index behavior |
| REQ-AI-README-007 | MUST | P1 | README: retrieval scoping to authorized data | compliant | README | README explains org/role/assignee vector prefilter and DB re-check |
| REQ-AI-README-008 | MUST | P1 | README: mutation intents permission-checked | compliant | README | README documents confirm endpoints and reuse of REST `TaskService` permission checks |
| REQ-AI-README-009 | MUST | P1 | README: all system prompts with comments | compliant | README | README links every prompt file and explains each prompt's purpose; comments and version constants remain in source |
| REQ-AI-README-010 | MUST | P1 | README: prompts versioning strategy | compliant | README | README describes prompt constants and source-controlled version strategy |
| REQ-AI-README-011 | MUST | P1 | README: known failure modes / hallucination | compliant | README | AI Trade-offs section documents grounding, prompt-injection, provider, and stub-mode risks |
| REQ-AI-README-012 | MUST | P1 | README: latency considerations and mitigation | compliant | README | Performance section covers retrieval/prompt/streaming latency and mitigation |
| REQ-AI-README-013 | MUST | P1 | README: cost estimation at projected scale | compliant | README | README AI Cost Estimate section gives projected monthly cost and assumptions |
| REQ-AI-VIDEO-001 | INFO | P1 | AI video walks through solution and tradeoffs | external | docs/video-script.md | Script covers architecture, RAG, conversational CRUD, guardrails, tradeoffs, and demo flow |
| REQ-AI-VIDEO-002 | MUST | P1 | AI video length: up to 10 minutes | external | docs/video-script.md | Script is structured as a 9:00 to 9:30 walkthrough; final recording must observe limit |
| REQ-AI-VIDEO-003 | MUST | P1 | AI video format: mp4 preferred or common formats | external | recording | Must be verified when the video artifact is exported |
| REQ-AI-VIDEO-004 | MUST | P1 | AI video file size: up to 300 MB | external | recording | Must be verified when the video artifact is exported |
| REQ-AI-VIDEO-005 | INFO | P1 | AI video: no editing required | external | recording | No repo artifact required; raw walkthrough is acceptable |
| REQ-AI-VIDEO-006 | MUST | P1 | AI video: shared link viewable to anyone | external | recording | Must be verified when the share link is generated |
| REQ-AI-SUBMIT-001 | MUST | P1 | AI submit via official portal Google Form | external | submission | Must be completed in the official portal after repo/video artifacts are finalized |
| REQ-AI-SUBMIT-002 | INFO | P1 | AI portal ensures tracking to hiring team | external | submission | Portal tracking is outside git and verified at submission time |
