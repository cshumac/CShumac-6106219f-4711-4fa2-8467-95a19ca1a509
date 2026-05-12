# Data Model (ERD)

![Entity-relationship diagram](./ERD.svg)

> Canonical source: [`docs/ERD.mmd`](./ERD.mmd). Re-render the SVG after
> any schema change with `npm run render:erd` (uses `mmdc` via `npx`,
> no permanent dependency).

Generated from the TypeORM entities under `apps/api/src/`. The relationships
shown are conceptual — the entities use plain `@Column` foreign-key columns
(`org_id`, `assignee_id`, etc.) rather than declared `@ManyToOne` relations, so
referential integrity is enforced in service code, not at the DB level.

```mermaid
erDiagram
    ORGANIZATION ||--o{ ORGANIZATION  : "parent_of (2-level max)"
    ORGANIZATION ||--o{ USER          : employs
    ORGANIZATION ||--o{ TASK          : owns
    ORGANIZATION ||--o{ CHAT_MESSAGE  : scopes
    ORGANIZATION ||--o{ TASK_EMBEDDING : scopes

    USER ||--o{ TASK           : created
    USER |o--o{ TASK           : assigned
    USER ||--o{ CHAT_MESSAGE   : wrote
    USER |o--o{ AUDIT_LOG      : actor
    USER ||--o{ LLM_INTERACTION : initiated

    TASK ||--|| TASK_EMBEDDING : indexed_as

    ORGANIZATION {
        string  id PK
        string  name
        string  parent_org_id FK "nullable, self-ref"
        date    created_at
        date    updated_at
    }

    USER {
        uuid    id PK
        string  email UK
        string  password_hash
        string  role "Owner|Admin|Viewer"
        string  org_id FK
        date    created_at
        date    updated_at
    }

    TASK {
        uuid    id PK
        string  title
        text    description "nullable"
        string  category "nullable"
        string  priority "low|med|high, nullable"
        json    tags
        int     estimated_effort "nullable"
        string  status
        string  assignee_id FK "nullable"
        string  org_id FK
        string  created_by_id FK
        date    created_at
        date    updated_at
    }

    AUDIT_LOG {
        uuid    id PK
        string  actor_id FK "nullable"
        string  action
        string  resource_type "nullable"
        string  resource_id "nullable"
        json    details "nullable"
        date    created_at "append-only"
    }

    CHAT_MESSAGE {
        uuid    id PK
        string  user_id FK
        string  org_id "snapshot at write time"
        string  role "user|assistant"
        text    content
        json    sources "TaskRef[], nullable"
        date    created_at
    }

    TASK_EMBEDDING {
        string  task_id PK,FK
        string  org_id
        string  role "owner role at index time"
        string  assignee_id "nullable"
        json    vector "number[]"
        date    updated_at
    }

    LLM_INTERACTION {
        uuid    id PK
        string  user_id FK
        string  route
        string  request_summary "truncated <=500 chars"
        string  response_summary "truncated <=500 chars"
        bool    canary_flagged
        int     latency_ms
        date    created_at
    }
```

## Notes

- **Organization hierarchy is 2-level max.** `parent_org_id` is nullable
  (root org). RBAC scoping treats a user's `effectiveOrgIds` as
  `{ownOrg, ...childOrgs}` for Owners/Admins.
- **Task RBAC** is enforced at the service layer: `org_id` scopes
  Owners/Admins; Viewers additionally require `assignee_id = currentUser.id`
  or `created_by_id = currentUser.id`.
- **`task_embeddings` 1:1 mirrors `tasks`.** `EmbeddingIndexService.indexTask`
  upserts both this row and the in-memory vector map after every successful
  task write; the in-memory map is rehydrated from this table on
  `OnModuleInit` so a process restart doesn't lose the index.
- **`chat_messages.org_id` is a snapshot**, not a live FK. If a user is
  reassigned across orgs, history reads filter by
  `user_id AND org_id IN effectiveOrgIds(currentUser)` so prior-org chat
  content stays inaccessible from the new org.
- **`llm_interactions` summaries are truncated at write time** (default
  500 chars) by `LlmAuditInterceptor` so the audit DB doesn't become a
  PII/prompt honeypot. Canary leaks are captured as a single boolean.
- **No declared FK constraints in TypeORM** — the columns are plain
  `@Column({ name: '..._id' })`. Indexed: `tasks.org_id`,
  `task_embeddings.org_id`, `chat_messages.user_id`, `chat_messages.org_id`,
  `chat_messages.created_at`, `audit_log.actor_id`, `audit_log.action`,
  `audit_log.created_at`, `organizations.parent_org_id`,
  `llm_interactions.user_id`, `llm_interactions.canary_flagged`,
  `llm_interactions.created_at`, plus `users.email` UNIQUE.
