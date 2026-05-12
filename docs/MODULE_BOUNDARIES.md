---
status: approved
project: TurboVets
owner: cshumac
last_updated: 2026-05-04
---

# Module Boundaries

Single solo owner (cshumac) for all modules during the 8-hour build. Boundaries exist to keep responsibilities crisp and prevent cross-cutting churn — the `module-boundary-warn.sh` hook flags writes that cross modules so they're intentional.

## Module map

| Module | Path | Owns | Imports allowed from |
|---|---|---|---|
| `apps/api` | `apps/api/**` | NestJS bootstrap, controllers, services, interceptors, NestJS modules, TypeORM datasource | `libs/data`, `libs/auth`, `libs/ai` |
| `apps/api-e2e` | `apps/api-e2e/**` | API e2e tests (jest) | `libs/data` (types only) |
| `apps/dashboard` | `apps/dashboard/**` | Angular standalone components, services, routes, HTTP interceptors, chat panel UI, Tailwind styles | `libs/data` (types only) |
| `apps/dashboard-e2e` | `apps/dashboard-e2e/**` | Playwright e2e for dashboard | `libs/data` (types only) |
| `libs/data` | `libs/data/**` | Shared TypeScript types: User, Org, Role enum, Permission enum, Task, AuditLog, ChatMessage, TaskRef, LlmInteraction, request/response DTOs | (none — leaf lib) |
| `libs/auth` | `libs/auth/**` | `@Roles()` decorator, `RolesGuard`, JWT strategy, role/permission types, password hashing helper | `libs/data` |
| `libs/ai` | `libs/ai/**` | `LlmClient` interface + `OpenAiLlmClient` + `StubLlmClient`, `EmbeddingIndexService`, `TaskChatAgent` factory, `CategorizationService`, guardrails (sanitizer/validator/canary/audit interceptor), versioned prompts | `libs/data` |
| `scripts` | `scripts/**` | `bench-ai.mjs`, `co-review/index.mjs` and helpers | (independent — node, no nx project deps) |

## Forbidden imports

- `apps/api` → `apps/dashboard` (and vice versa). They communicate over HTTP only.
- `libs/data` → ANY other lib or app (must remain a leaf).
- `libs/auth` → `libs/ai` (auth must stay LLM-agnostic).
- `libs/ai` → `apps/*` (libs cannot depend on apps).
- Any code outside `libs/ai/src/llm/` should NOT import the `openai` package directly. Always go through `LlmClient`.

## Cross-module write checklist

When a change spans two modules, in commit message:
1. Name both modules in the subject (`feat(03): tasks rbac (apps/api, libs/auth, libs/data)`)
2. Verify each module independently still passes `npx nx lint <project>` and `npx nx test <project>`
3. Update `docs/MODULE_BOUNDARIES.md` if the import map changed

## Module-boundary-warn hook

`.claude/hooks/module-boundary-warn.sh` runs PreToolUse on `Write|Edit`. It is **advisory** during the 8-hour build (warns, doesn't block). If it fires, confirm the write is intentional and that this file's import map still holds.
