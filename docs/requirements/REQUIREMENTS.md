---
status: extracted_verbatim
sources:
  - docs/requirements/Full Stack Assessment.pdf
  - docs/requirements/AI-Powered Extensions — Secure Task Management System.pdf
extracted_by: claude-opus-4-7 (general-purpose agent)
extracted_at: 2026-05-04
---

# TurboVets Assessment Requirements (verbatim extract)

> The PDFs in `docs/requirements/` remain the canonical source of truth.
> This file is a structured, REQ-ID-tagged extraction for grep/hooks/agent tooling.
> If you find any difference between this file and the PDFs, the PDFs win — file an update.

## Overview

> Source: Full Stack Assessment.pdf, page 1

- **REQ-FS-STRUCT-001** | INFO | P0 — Design and implement a secure Task Management System using role-based access control (RBAC) in a modular NX monorepo.
- **REQ-FS-STRUCT-002** | MUST | P0 — The system must allow users to manage tasks securely, ensuring only authorized users can access and modify data based on their roles and organizational hierarchy.

## Time Limit

> Source: Full Stack Assessment.pdf, page 1

- **REQ-FS-STRUCT-003** | INFO | P0 — Most candidates spend around 8 hours on this assessment. We do not expect a fully complete solution.
- **REQ-FS-STRUCT-004** | SHOULD | P0 — Focus on correctness, security, and clear reasoning over feature completeness or polish.
- **REQ-FS-STRUCT-005** | MUST | P0 — **Document any tradeoffs or unfinished areas in your README.**

## Monorepo Structure (NX Workspace)

> Source: Full Stack Assessment.pdf, page 1

### Repository Naming

- **REQ-FS-SUBMIT-001** | MUST | P0 — Please name your repository with your first name’s first letter, last name, a hyphen (-) and a randomly generated uuid.
- **REQ-FS-SUBMIT-002** | INFO | P0 — **Example:** John Doe → `jdoe-0a19fc14-d0eb-42ed-850d-63023568a3e3`

### Workspace Layout

```
apps/
  api/        → NestJS backend
  dashboard/  → Angular frontend

libs/
  data/       → Shared TypeScript interfaces and DTOs
  auth/       → Reusable RBAC logic and decorators
```

- **REQ-FS-STRUCT-006** | MUST | P0 — `apps/api/` → NestJS backend
- **REQ-FS-STRUCT-007** | MUST | P0 — `apps/dashboard/` → Angular frontend
- **REQ-FS-STRUCT-008** | MUST | P0 — `libs/data/` → Shared TypeScript interfaces and DTOs
- **REQ-FS-STRUCT-009** | MUST | P0 — `libs/auth/` → Reusable RBAC logic and decorators

## Core Features

> Source: Full Stack Assessment.pdf, page 2

### Backend (NestJS + TypeORM + SQLite/PostgreSQL)

- **REQ-FS-STRUCT-010** | MUST | P0 — Backend (NestJS + TypeORM + SQLite/PostgreSQL)

#### Data Models

- **REQ-FS-MODELS-001** | MUST | P0 — Users
- **REQ-FS-MODELS-002** | MUST | P0 — Organizations (2-level hierarchy)
- **REQ-FS-MODELS-003** | MUST | P0 — Roles: Owner, Admin, Viewer
- **REQ-FS-MODELS-004** | MUST | P0 — Permissions
- **REQ-FS-MODELS-005** | MUST | P0 — Tasks (resource)

#### Access Control Logic

- **REQ-FS-RBAC-001** | MUST | P0 — Implement decorators and guards for access checks
- **REQ-FS-RBAC-002** | MUST | P0 — Enforce ownership and organization-level access
- **REQ-FS-RBAC-003** | MUST | P0 — Implement role inheritance logic
- **REQ-FS-RBAC-004** | MUST | P0 — Scope task visibility based on role
- **REQ-FS-RBAC-005** | MUST | P0 — Implement basic audit logging (console or file)

#### API Endpoints

- **REQ-FS-API-001** | MUST | P0 — `POST /tasks` — Create task (with permission check)
- **REQ-FS-API-002** | MUST | P0 — `GET /tasks` — List accessible tasks (scoped to role and organization)
- **REQ-FS-API-003** | MUST | P0 — `PUT /tasks/:id` — Edit task (if permitted)
- **REQ-FS-API-004** | MUST | P0 — `DELETE /tasks/:id` — Delete task (if permitted)
- **REQ-FS-API-005** | MUST | P0 — `GET /audit-log` — View access logs (Owner and Admin only)

#### Authentication Requirements

- **REQ-FS-AUTH-001** | MUST_NOT | P0 — Do **not** use mock authentication
- **REQ-FS-AUTH-002** | MUST | P0 — Implement real authentication using **JWT**
- **REQ-FS-AUTH-003** | MUST | P0 — Authenticate via login and include token in all requests
- **REQ-FS-AUTH-004** | MUST | P0 — Include token verification middleware or guards on all endpoints

### Frontend (Angular + TailwindCSS)

> Source: Full Stack Assessment.pdf, page 3

- **REQ-FS-FE-001** | MUST | P0 — Frontend (Angular + TailwindCSS)

#### Task Management Dashboard

- **REQ-FS-FE-002** | MUST | P0 — Create, edit, and delete tasks
- **REQ-FS-FE-003** | MUST | P0 — Sort, filter, and categorize tasks (e.g., Work, Personal)
- **REQ-FS-FE-004** | MUST | P0 — Drag-and-drop for task reordering or status changes
- **REQ-FS-FE-005** | MUST | P0 — Fully responsive design (mobile to desktop)

#### Authentication UI

- **REQ-FS-FE-006** | MUST | P0 — Login UI that authenticates against the backend
- **REQ-FS-FE-007** | MUST | P0 — Store JWT after login
- **REQ-FS-FE-008** | MUST | P0 — Attach JWT to all API requests

#### State Management

- **REQ-FS-FE-009** | MUST | P0 — Use any state management solution of your choice

## Bonus Features (Optional)

> Source: Full Stack Assessment.pdf, page 3

- **REQ-FS-BONUS-001** | MAY | P2 — Task completion visualization (e.g., bar chart)
- **REQ-FS-BONUS-002** | MAY | P2 — Dark/light mode toggle
- **REQ-FS-BONUS-003** | MAY | P2 — Keyboard shortcuts for task actions

## Testing Strategy

> Source: Full Stack Assessment.pdf, page 3

### Backend

- **REQ-FS-TEST-001** | MUST | P0 — Use **Jest**
- **REQ-FS-TEST-002** | MUST | P0 — Test RBAC logic, authentication, and API endpoints

### Frontend

- **REQ-FS-TEST-003** | MUST | P0 — Use **Jest** or **Karma**
- **REQ-FS-TEST-004** | MUST | P0 — Test components and state management logic

## README Requirements (Must Include)

> Source: Full Stack Assessment.pdf, page 4

### Setup Instructions

- **REQ-FS-README-001** | MUST | P0 — How to run backend and frontend applications
- **REQ-FS-README-002** | MUST | P0 — `.env` configuration (JWT secrets, database config)

### Architecture Overview

- **REQ-FS-README-003** | MUST | P0 — NX monorepo layout and rationale
- **REQ-FS-README-004** | MUST | P0 — Explanation of shared libraries and modules

### Data Model Explanation

- **REQ-FS-README-005** | MUST | P0 — Schema description
- **REQ-FS-README-006** | MUST | P0 — ERD or diagram

### Access Control Implementation

- **REQ-FS-README-007** | MUST | P0 — Role, permission, and organization hierarchy
- **REQ-FS-README-008** | MUST | P0 — How JWT authentication integrates with access control

### API Documentation

- **REQ-FS-README-009** | MUST | P0 — Endpoint list
- **REQ-FS-README-010** | MUST | P0 — Sample requests and responses

### Future Considerations

- **REQ-FS-README-011** | MUST | P0 — Advanced role delegation
- **REQ-FS-README-012** | MUST | P0 — Production-ready security:
  - JWT refresh tokens
  - CSRF protection
  - RBAC caching
- **REQ-FS-README-013** | MUST | P0 — Efficient scaling of permission checks

## Video Guidelines

> Source: Full Stack Assessment.pdf, page 5

- **REQ-FS-VIDEO-001** | INFO | P0 — The video should briefly walk through your solution, highlight key technical decisions (especially around authentication and RBAC), and explain any tradeoffs or unfinished areas.
- **REQ-FS-VIDEO-002** | MUST | P0 — Length: Up to 10 minutes
- **REQ-FS-VIDEO-003** | MUST | P0 — Format: .mp4 (preferred) or other common formats (.mov, .avi, .wmv, .mkv)
- **REQ-FS-VIDEO-004** | MUST | P0 — File size (if uploading): Up to 300 MB
- **REQ-FS-VIDEO-005** | INFO | P0 — Editing: No editing required. Focus on clarity and technical explanation.
- **REQ-FS-VIDEO-006** | MUST | P0 — If sharing a link: Ensure “anyone with the link can view”

## Evaluation Criteria

> Source: Full Stack Assessment.pdf, page 5

- **REQ-FS-EVAL-001** | INFO | P0 — Secure and correct RBAC implementation
- **REQ-FS-EVAL-002** | INFO | P0 — JWT-based authentication
- **REQ-FS-EVAL-003** | INFO | P0 — Clean, modular NX architecture
- **REQ-FS-EVAL-004** | INFO | P0 — Code clarity, structure, and maintainability
- **REQ-FS-EVAL-005** | INFO | P0 — Responsive and intuitive UI
- **REQ-FS-EVAL-006** | INFO | P0 — Test coverage
- **REQ-FS-EVAL-007** | INFO | P0 — Documentation quality
- **REQ-FS-EVAL-008** | INFO | P2 — Bonus for elegant UI/UX or advanced features

## Important Submission Instructions

> Source: Full Stack Assessment.pdf, page 5

- **REQ-FS-SUBMIT-003** | MUST | P0 — Submit your completed work through the official portal: https://forms.gle/1iJ2AHzMWsWecLUE6
- **REQ-FS-SUBMIT-004** | INFO | P0 — This portal ensures proper tracking and routing to the hiring team

---

## AI-Powered Extensions — Secure Task Management System

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 1

### Addendum to the Full Stack Coding Challenge

- **REQ-AI-RAG-001** | INFO | P1 — This document extends the base Task Management System you will build, with applied AI capabilities.
- **REQ-AI-RAG-002** | MUST | P1 — Candidates should implement the **RAG Chat Module** as a required addition and select **at least two** concepts from the Advanced AI Features menu.

## Module 1: RAG-Powered Task Chat (Required)

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 1

### Concept

- **REQ-AI-RAG-003** | MUST | P1 — Give every user a conversational interface that can answer natural-language questions about their tasks, activity history, and productivity patterns. The system retrieves relevant task records, enriches them with context, and passes them to an LLM to generate grounded, citation-backed answers.

### Architecture

- **REQ-AI-RAG-004** | INFO | P1 — *(diagram summary, not verbatim text)* Architecture diagram: Angular UI (Chat panel, Streaming) — query/response — `/chat/ask` (NestJS, RAG engine) — semantic search/results — Vector store (pgvector / ChromaDB); `/chat/ask` — augmented prompt/response — LLM API (Claude / OpenAI).

### Data Pipeline

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 2

#### 1. Embedding Generation

- **REQ-AI-RAG-005** | MUST | P1 — Every time a task is created or updated, generate an embedding from a composite text representation:

```
[Title]: Fix login redirect bug
[Description]: Users are redirected to /home instead of /dashboard after OAuth login
[Category]: Work → Engineering
[Status]: In Progress
[Created]: 2026-03-15
[Assignee]: Jane (Admin, Org: Acme Corp)
[Tags]: bug, auth, frontend
[Activity]: Moved from "To Do" to "In Progress" on 2026-03-20.
            Comment by Alex: "Reproduced on staging."
```

- **REQ-AI-RAG-006** | MUST | P1 — Store the vector alongside the task ID, org ID, and role metadata so retrieval respects RBAC boundaries.

#### 2. Retrieval Strategy

| Step | Detail |
|---|---|
| **Query embedding** | Embed the user's natural-language question with the same model used for tasks. |
| **Scoped search** | Filter the vector store to only return tasks the requesting user is authorized to see (org ID + role). |
| **Top-K retrieval** | Return the top 5–10 most semantically similar task documents. |
| **Re-ranking (optional)** | Apply a cross-encoder or keyword overlap re-ranker to tighten relevance. |

- **REQ-AI-RAG-007** | MUST | P1 — Query embedding: Embed the user's natural-language question with the same model used for tasks.
- **REQ-AI-RAG-008** | MUST | P1 — Scoped search: Filter the vector store to only return tasks the requesting user is authorized to see (org ID + role).
- **REQ-AI-RAG-009** | MUST | P1 — Top-K retrieval: Return the top 5–10 most semantically similar task documents.
- **REQ-AI-RAG-010** | MAY | P2 — Re-ranking (optional): Apply a cross-encoder or keyword overlap re-ranker to tighten relevance.

#### 3. Augmented Prompt Construction

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 2–3

```
SYSTEM:
You are a task management assistant. Answer the user's question using ONLY
the retrieved task records below. Cite task IDs when referencing specific
tasks. If the information is not present in the context, say so.

CONTEXT (retrieved tasks):
{retrieved_task_documents}

USER:
{user_question}
```

- **REQ-AI-RAG-011** | MUST | P1 — Implement the augmented prompt construction using the SYSTEM/CONTEXT/USER template above.

### API Endpoints

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 3

```
POST /chat/ask
  Headers: Authorization: Bearer <JWT>
  Body:    { "message": "What bugs have we fixed this sprint?" }
  Response (streamed or JSON):
  {
    "answer": "This sprint, 3 bugs were closed: ...",
    "sources": [
      { "taskId": "task-0042", "title": "Fix login redirect", "similarity": 0.91 },
      { "taskId": "task-0038", "title": "Patch XSS in comments", "similarity": 0.87 }
    ]
  }

GET /chat/history
  Headers: Authorization: Bearer <JWT>
  Query:    ?limit=20&before=<cursor>
  Response: paginated list of past chat messages for the authenticated user
```

- **REQ-AI-ENDPOINT-001** | MUST | P1 — `POST /chat/ask` per the fenced block above (Headers: `Authorization: Bearer <JWT>`; Body: `{ "message": "What bugs have we fixed this sprint?" }`; Response streamed or JSON with `answer` and `sources[]` of `{taskId, title, similarity}`). The fenced code block immediately above this REQ-ID is the verbatim specification.
- **REQ-AI-ENDPOINT-002** | MUST | P1 — `GET /chat/history` — Headers: `Authorization: Bearer <JWT>`; Query: `?limit=20&before=<cursor>`; Response: paginated list of past chat messages for the authenticated user.

### Frontend — Chat Panel

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 3–4

- **REQ-AI-FE-001** | MUST | P1 — Build a slide-out or embedded chat panel in the Angular dashboard with the following UX:
- **REQ-AI-FE-002** | MUST | P1 — **Message input** with send button and Enter-to-submit.
- **REQ-AI-FE-003** | MUST | P1 — **Streaming token display** — render the LLM response incrementally (SSE or WebSocket).
- **REQ-AI-FE-004** | MUST | P1 — **Source cards** — beneath each answer, show clickable references to the cited tasks. Clicking a source card navigates to that task's detail view.
- **REQ-AI-FE-005** | MUST | P1 — **Conversation memory** — maintain a short rolling context window (last 5 exchanges) so follow-up questions work: "What about that login bug?" resolves from prior context.
- **REQ-AI-FE-006** | MUST | P1 — **Suggested prompts** — on first open, show starter chips: "What did I finish last week?", "Show overdue tasks", "Summarize my team's progress."

### Example Conversations

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 4

- **REQ-AI-RAG-012** | INFO | P1 — **User:** What has my team accomplished this month? — **Assistant:** Your team (Acme Corp → Engineering) closed 14 tasks in March 2026. Highlights include completing the OAuth migration (task-0031), shipping the new dashboard layout (task-0027), and resolving 5 high-priority bugs. There are still 3 tasks in review. [Sources: task-0031, task-0027, task-0019, ...]
- **REQ-AI-RAG-013** | INFO | P1 — **User:** Create a task to write unit tests for the auth module. — **Assistant:** I've created the task: - **Title:** Write unit tests for auth module - **Category:** Work → Engineering - **Status:** To Do - **Assigned to:** You — Want me to set a due date or priority?
- **REQ-AI-RAG-014** | INFO | P1 — **User:** What's been blocking the API refactor? — **Assistant:** Based on the activity log for task-0044 ("API Refactor — v2 endpoints"), the main blockers are: (1) a dependency on the database migration in task-0041, which is still in progress, and (2) a comment from Dave on March 18 noting that the OpenAPI spec hasn't been finalized. [Sources: task-0044, task-0041]

### RBAC Integration

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 4

- **REQ-AI-RBAC-001** | MUST | P1 — The RAG pipeline **must** enforce the same access control as the REST API:
- **REQ-AI-RBAC-002** | MUST | P1 — **Viewers** can only query tasks they are explicitly assigned to or that belong to their org at their visibility level.
- **REQ-AI-RBAC-003** | MUST | P1 — **Admins** can query all tasks within their organization.
- **REQ-AI-RBAC-004** | MUST | P1 — **Owners** can query across child organizations.
- **REQ-AI-RBAC-005** | MUST | P1 — Vector store queries must include a metadata filter for `orgId` and `role` before any semantic matching occurs. Never rely on the LLM to filter — enforce at the retrieval layer.

### Evaluation Criteria for This Module

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 5

| Criterion | Weight |
|---|---|
| Correct RBAC-scoped retrieval (no data leakage) | 30% |
| Answer quality and grounding (cites real tasks, doesn't hallucinate) | 25% |
| Embedding pipeline (auto-indexes on task CRUD) | 20% |
| Chat UX (streaming, sources, follow-ups) | 15% |
| Task creation via chat (intent detection + API call) | 10% |

- **REQ-AI-EVAL-M1-001** | INFO | P1 — Correct RBAC-scoped retrieval (no data leakage) — 30%
- **REQ-AI-EVAL-M1-002** | INFO | P1 — Answer quality and grounding (cites real tasks, doesn't hallucinate) — 25%
- **REQ-AI-EVAL-M1-003** | INFO | P1 — Embedding pipeline (auto-indexes on task CRUD) — 20%
- **REQ-AI-EVAL-M1-004** | INFO | P1 — Chat UX (streaming, sources, follow-ups) — 15%
- **REQ-AI-EVAL-M1-005** | INFO | P1 — Task creation via chat (intent detection + API call) — 10%

## 🧪 Module 2: Advanced AI Features Menu (Pick ≥ 2)

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 5

### A. Intent Detection & Conversational Task CRUD

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 5–6

- **REQ-AI-ADV-A-001** | MAY | P1 — Go beyond simple Q&A — let users create, update, and delete tasks entirely through natural language.
- **REQ-AI-ADV-A-002** | MAY | P1 — **How it works:** Classify the user's message into an intent: `query`, `create_task`, `update_task`, `delete_task`, `status_report`, `unknown`.
- **REQ-AI-ADV-A-003** | MAY | P1 — For mutation intents, extract structured parameters (title, description, category, assignee, due date) using function calling or structured output.
- **REQ-AI-ADV-A-004** | MAY | P1 — Confirm destructive actions before executing.
- **REQ-AI-ADV-A-005** | MAY | P1 — Call the existing REST API internally and return the result conversationally.
- **REQ-AI-ADV-A-006** | INFO | P1 — **Implementation hint:** Use LLM function/tool calling. Define tools like `create_task(title, description, category, priority, assignee)` and let the model decide when to invoke them.
- **REQ-AI-ADV-A-007** | INFO | P1 — Example:

```
POST /chat/ask
Body: { "message": "Remind me to review PRs every Friday at 3pm" }
→ Detected intent: create_task
→ Extracted: { title: "Review PRs", recurrence: "weekly/friday/15:00", category: "Work" }
→ Confirmation: "I'll create a recurring task 'Review PRs' every Friday at 3 PM. Confirm?"
```

### B. Semantic Task Deduplication

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 6

- **REQ-AI-ADV-B-001** | MAY | P1 — Before a new task is saved, run its embedding against existing tasks. If cosine similarity exceeds a threshold (e.g., 0.92), warn the user about potential duplicates.
- **REQ-AI-ADV-B-002** | MAY | P1 — **Requirements:** Show the candidate duplicate(s) with similarity scores.
- **REQ-AI-ADV-B-003** | MAY | P1 — Let the user merge, skip, or create anyway.
- **REQ-AI-ADV-B-004** | MAY | P1 — Log deduplication events for audit.

### C. AI-Generated Summaries & Standup Reports

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 6

- **REQ-AI-ADV-C-001** | MAY | P1 — Add a `/reports/standup` endpoint that generates a daily standup summary for a user or team.
- **REQ-AI-ADV-C-002** | MAY | P1 — **Pipeline:** Retrieve all tasks updated in the last 24 hours (scoped by RBAC).
- **REQ-AI-ADV-C-003** | MAY | P1 — Group by status change (completed, started, blocked).
- **REQ-AI-ADV-C-004** | MAY | P1 — Pass to LLM with a structured prompt requesting standup format.
- **REQ-AI-ADV-C-005** | MAY | P1 — Return markdown or render in the dashboard.
- **REQ-AI-ADV-C-006** | MAY | P2 — **Bonus:** Schedule this as a cron job and deliver via email or a Slack-style notification panel.

### D. Smart Categorization & Auto-Tagging

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 6–7

- **REQ-AI-ADV-D-001** | MAY | P1 — When a user creates a task with only a title and description, use an LLM to suggest:
- **REQ-AI-ADV-D-002** | MAY | P1 — **Category** (Work, Personal, Health, Finance, etc.)
- **REQ-AI-ADV-D-003** | MAY | P1 — **Priority** (Critical, High, Medium, Low)
- **REQ-AI-ADV-D-004** | MAY | P1 — **Tags** (extracted key entities and topics)
- **REQ-AI-ADV-D-005** | MAY | P1 — **Estimated effort** (Small / Medium / Large)
- **REQ-AI-ADV-D-006** | MAY | P1 — **Implementation:** Call the LLM with few-shot examples of previously categorized tasks.
- **REQ-AI-ADV-D-007** | MAY | P1 — Present suggestions as editable chips in the UI — the user confirms or overrides.
- **REQ-AI-ADV-D-008** | MAY | P1 — Track acceptance rate as a quality metric.

### E. Anomaly Detection & Productivity Insights

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 7

- **REQ-AI-ADV-E-001** | MAY | P1 — Analyze task completion patterns and surface insights:
- **REQ-AI-ADV-E-002** | INFO | P1 — "You typically complete 4 tasks/day but only finished 1 yesterday."
- **REQ-AI-ADV-E-003** | INFO | P1 — "3 tasks have been in 'In Progress' for over 2 weeks."
- **REQ-AI-ADV-E-004** | INFO | P1 — "Your team's throughput dropped 30% this sprint vs. last."
- **REQ-AI-ADV-E-005** | MAY | P1 — **Implementation options: Rule-based:** Simple heuristics on task timestamps.
- **REQ-AI-ADV-E-006** | MAY | P1 — **LLM-based:** Feed aggregated stats into a prompt that generates natural-language insights.
- **REQ-AI-ADV-E-007** | MAY | P1 — **Hybrid:** Rules detect anomalies, LLM narrates them.
- **REQ-AI-ADV-E-008** | MAY | P1 — Add a `/insights` endpoint and an "Insights" card on the dashboard.

### F. Embedding-Powered Task Search

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 7

- **REQ-AI-ADV-F-001** | MAY | P1 — Replace or augment the existing keyword-based task filter with semantic search.
- **REQ-AI-ADV-F-002** | MAY | P1 — User types "things related to authentication" → returns tasks about OAuth, JWT, login, SSO, even if they never use the word "authentication."
- **REQ-AI-ADV-F-003** | MAY | P1 — Implement as a search bar mode toggle: **Keyword** | **Semantic**.
- **REQ-AI-ADV-F-004** | MAY | P1 — Show similarity scores alongside results.

### G. Multi-Modal Task Input

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 7–8

- **REQ-AI-ADV-G-001** | MAY | P1 — Allow users to create tasks from non-text inputs:
- **REQ-AI-ADV-G-002** | MAY | P1 — **Voice:** Integrate the Web Speech API (browser-native) to transcribe voice input, then run through intent detection.
- **REQ-AI-ADV-G-003** | MAY | P1 — **Image / Screenshot:** User uploads a screenshot of a bug → use a vision-capable LLM to extract a title, description, and steps to reproduce.
- **REQ-AI-ADV-G-004** | MAY | P1 — **Document / PDF:** User drops a requirements doc → LLM parses it into a set of draft tasks.

### H. Prompt Injection Guardrails

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 8

- **REQ-AI-ADV-H-001** | MAY | P1 — Since the system passes user input into LLM prompts, implement defenses:
- **REQ-AI-ADV-H-002** | MAY | P1 — **Input sanitization** — strip or escape prompt-injection patterns before building the augmented prompt.
- **REQ-AI-ADV-H-003** | MAY | P1 — **Output validation** — if the LLM returns tool calls, validate parameters against a schema before executing.
- **REQ-AI-ADV-H-004** | MAY | P1 — **Canary tokens** — embed hidden tokens in the system prompt; if they appear in the output, flag the response.
- **REQ-AI-ADV-H-005** | MAY | P1 — **Rate limiting** — throttle `/chat/ask` per user to prevent abuse.
- **REQ-AI-ADV-H-006** | MAY | P1 — **Logging** — log all LLM interactions (input + output) for audit, respecting PII policies.
- **REQ-AI-ADV-H-007** | MAY | P1 — **Evaluation:** Provide a test suite of known prompt injection attempts and demonstrate that the system handles them safely.

### I. Fine-Tuned Task Classifier (Stretch)

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 8

- **REQ-AI-ADV-I-001** | MAY | P2 — Train or fine-tune a small model (e.g., a LoRA adapter on a 7B model, or fine-tune an embedding model) on the system's historical task data to improve:
- **REQ-AI-ADV-I-002** | MAY | P2 — Category prediction accuracy
- **REQ-AI-ADV-I-003** | MAY | P2 — Effort estimation
- **REQ-AI-ADV-I-004** | MAY | P2 — Priority assignment
- **REQ-AI-ADV-I-005** | MAY | P2 — **Deliverable:** A training script, evaluation metrics (accuracy, F1), and a comparison against zero-shot LLM classification.

### J. Agent-Based Task Orchestration

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 8–9

- **REQ-AI-ADV-J-001** | MAY | P1 — Build a lightweight agent loop that can execute multi-step plans:
- **REQ-AI-ADV-J-002** | INFO | P1 — Example:

```
User: "Set up everything we need for the Q3 launch."

Agent plan:
  1. Create task: "Finalize Q3 feature list" → assigned to Product
  2. Create task: "QA regression suite for Q3" → assigned to Engineering
  3. Create task: "Prepare launch marketing assets" → assigned to Marketing
  4. Create task: "Schedule launch retrospective" → assigned to PM

Agent: "I've drafted 4 tasks for the Q3 launch. Review and confirm?"
```

- **REQ-AI-ADV-J-003** | MAY | P1 — **Requirements:** Use a plan-then-execute pattern.
- **REQ-AI-ADV-J-004** | MAY | P1 — The agent must respect RBAC — it can only create tasks in orgs/roles the user has access to.
- **REQ-AI-ADV-J-005** | MAY | P1 — All actions are confirmed before commit.

## 🏗 Implementation Notes

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 9

### Recommended Tech Stack Additions

| Concern | Options |
|---|---|
| Vector store | pgvector (PostgreSQL extension), ChromaDB, Qdrant, or Pinecone |
| Embedding model | OpenAI `text-embedding-3-small`, Cohere `embed-v3`, or local `all-MiniLM-L6-v2` via ONNX |
| LLM | Claude (Anthropic API), GPT-4o (OpenAI), or local Ollama for dev |
| Streaming | Server-Sent Events (SSE) from NestJS to Angular |
| Speech-to-text | Web Speech API (browser) or Whisper API |
| Scheduling | `@nestjs/schedule` (cron) for standup reports |

- **REQ-AI-STACK-001** | SHOULD | P1 — Vector store: pgvector (PostgreSQL extension), ChromaDB, Qdrant, or Pinecone
- **REQ-AI-STACK-002** | SHOULD | P1 — Embedding model: OpenAI `text-embedding-3-small`, Cohere `embed-v3`, or local `all-MiniLM-L6-v2` via ONNX
- **REQ-AI-STACK-003** | SHOULD | P1 — LLM: Claude (Anthropic API), GPT-4o (OpenAI), or local Ollama for dev
- **REQ-AI-STACK-004** | SHOULD | P1 — Streaming: Server-Sent Events (SSE) from NestJS to Angular
- **REQ-AI-STACK-005** | SHOULD | P1 — Speech-to-text: Web Speech API (browser) or Whisper API
- **REQ-AI-STACK-006** | SHOULD | P1 — Scheduling: `@nestjs/schedule` (cron) for standup reports

### NX Library Additions

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 10

```
libs/
  ai/
    ├── embeddings/  → Embedding generation & vector store client
    ├── rag/         → Retrieval, prompt construction, LLM client
    ├── intents/     → Intent classification & parameter extraction
    └── guardrails/  → Input sanitization, output validation, canary checks
```

- **REQ-AI-LIB-001** | MUST | P1 — `libs/ai/embeddings/` → Embedding generation & vector store client
- **REQ-AI-LIB-002** | MUST | P1 — `libs/ai/rag/` → Retrieval, prompt construction, LLM client
- **REQ-AI-LIB-003** | MUST | P1 — `libs/ai/intents/` → Intent classification & parameter extraction
- **REQ-AI-LIB-004** | MUST | P1 — `libs/ai/guardrails/` → Input sanitization, output validation, canary checks

### Environment Variables

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 10

```
# AI Configuration
LLM_PROVIDER=anthropic            # anthropic | openai | ollama
LLM_API_KEY=sk-ant-...
LLM_MODEL=claude-sonnet-4-20250514
EMBEDDING_PROVIDER=openai
EMBEDDING_API_KEY=sk-...
EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSIONS=1536

# Vector Store
VECTOR_STORE=pgvector             # pgvector | chroma | qdrant
VECTOR_STORE_URL=postgresql://...
CHROMA_URL=http://localhost:8000  # if using ChromaDB

# Guardrails
MAX_CHAT_REQUESTS_PER_MINUTE=20
LOG_LLM_INTERACTIONS=true
CANARY_TOKEN=__SYSTEM_BOUNDARY_42__
```

- **REQ-AI-ENV-001** | MUST | P1 — `LLM_PROVIDER=anthropic` (anthropic | openai | ollama)
- **REQ-AI-ENV-002** | MUST | P1 — `LLM_API_KEY=sk-ant-...`
- **REQ-AI-ENV-003** | MUST | P1 — `LLM_MODEL=claude-sonnet-4-20250514`
- **REQ-AI-ENV-004** | MUST | P1 — `EMBEDDING_PROVIDER=openai`
- **REQ-AI-ENV-005** | MUST | P1 — `EMBEDDING_API_KEY=sk-...`
- **REQ-AI-ENV-006** | MUST | P1 — `EMBEDDING_MODEL=text-embedding-3-small`
- **REQ-AI-ENV-007** | MUST | P1 — `EMBEDDING_DIMENSIONS=1536`
- **REQ-AI-ENV-008** | MUST | P1 — `VECTOR_STORE=pgvector` (pgvector | chroma | qdrant)
- **REQ-AI-ENV-009** | MUST | P1 — `VECTOR_STORE_URL=postgresql://...`
- **REQ-AI-ENV-010** | SHOULD | P1 — `CHROMA_URL=http://localhost:8000` (if using ChromaDB) *(conditional on choosing ChromaDB as the vector store)*
- **REQ-AI-ENV-011** | MUST | P1 — `MAX_CHAT_REQUESTS_PER_MINUTE=20`
- **REQ-AI-ENV-012** | MUST | P1 — `LOG_LLM_INTERACTIONS=true`
- **REQ-AI-ENV-013** | MUST | P1 — `CANARY_TOKEN=__SYSTEM_BOUNDARY_42__`

## 📊 Updated Evaluation Criteria

> Source: AI-Powered Extensions — Secure Task Management System.pdf, pages 10–11

| Criterion | Weight |
|---|---|
| Base challenge (RBAC, JWT, NX, UI, tests) | 50% |
| RAG Chat Module (required) | 25% |
| Advanced AI Features (pick ≥ 2) | 15% |
| Documentation & architecture clarity | 10% |

- **REQ-AI-EVAL-OVERALL-001** | INFO | P0 — Base challenge (RBAC, JWT, NX, UI, tests) — 50%
- **REQ-AI-EVAL-OVERALL-002** | INFO | P1 — RAG Chat Module (required) — 25%
- **REQ-AI-EVAL-OVERALL-003** | INFO | P1 — Advanced AI Features (pick ≥ 2) — 15%
- **REQ-AI-EVAL-OVERALL-004** | INFO | P1 — Documentation & architecture clarity — 10%

### Bonus Points

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 11

- **REQ-AI-BONUS-001** | MAY | P2 — Streaming responses with visible token rendering
- **REQ-AI-BONUS-002** | MAY | P2 — Thoughtful prompt engineering with version-controlled prompts
- **REQ-AI-BONUS-003** | MAY | P2 — Guardrails test suite with adversarial examples
- **REQ-AI-BONUS-004** | MAY | P2 — Performance benchmarks (retrieval latency, embedding throughput)
- **REQ-AI-BONUS-005** | MAY | P2 — Demo video or walkthrough showing the AI features in action

## 📚 README Additions (Required)

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 11

- **REQ-AI-README-001** | MUST | P1 — Your README must include these additional sections:

### AI Architecture

- **REQ-AI-README-002** | MUST | P1 — Diagram showing the RAG pipeline end-to-end.
- **REQ-AI-README-003** | MUST | P1 — Explanation of how embeddings are generated and indexed.
- **REQ-AI-README-004** | MUST | P1 — Description of the prompt templates used and why.

### Vector Store Schema

- **REQ-AI-README-005** | MUST | P1 — Fields stored alongside embeddings (task ID, org ID, role metadata).
- **REQ-AI-README-006** | MUST | P1 — Index configuration and similarity metric (cosine, dot product, etc.).

### RBAC in the AI Layer

- **REQ-AI-README-007** | MUST | P1 — How retrieval is scoped to authorized data.
- **REQ-AI-README-008** | MUST | P1 — How mutation intents (create/update/delete via chat) are permission-checked.

### Prompt Engineering

- **REQ-AI-README-009** | MUST | P1 — All system prompts used, with comments explaining design choices.
- **REQ-AI-README-010** | MUST | P1 — Versioning strategy for prompts (e.g., stored in a `prompts/` directory).

### AI Trade-offs & Limitations

- **REQ-AI-README-011** | MUST | P1 — Known failure modes (e.g., hallucination on ambiguous queries).
- **REQ-AI-README-012** | MUST | P1 — Latency considerations and how you mitigate them.
- **REQ-AI-README-013** | MUST | P1 — Cost estimation for LLM API calls at projected scale.

## Video Guidelines

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 12

- **REQ-AI-VIDEO-001** | INFO | P1 — The video should briefly walk through your solution, highlight key technical decisions and explain any tradeoffs or unfinished areas.
- **REQ-AI-VIDEO-002** | MUST | P1 — Length: Up to 10 minutes
- **REQ-AI-VIDEO-003** | MUST | P1 — Format: .mp4 (preferred) or other common formats (.mov, .avi, .wmv, .mkv)
- **REQ-AI-VIDEO-004** | MUST | P1 — File size (if uploading): Up to 300 MB
- **REQ-AI-VIDEO-005** | INFO | P1 — Editing: No editing required. Focus on clarity and technical explanation.
- **REQ-AI-VIDEO-006** | MUST | P1 — If sharing a link: Ensure "anyone with the link can view"

## Important Submission Instructions

> Source: AI-Powered Extensions — Secure Task Management System.pdf, page 12

- **REQ-AI-SUBMIT-001** | MUST | P1 — Submit your completed work through the official portal: https://forms.gle/1iJ2AHzMWsWecLUE6
- **REQ-AI-SUBMIT-002** | INFO | P1 — This portal ensures proper tracking and routing to the hiring team
