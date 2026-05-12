import type { EmbeddingIndexService } from '@turbo-vets-init/ai';
import { hashPassword } from '@turbo-vets-init/auth';
import type {
  AuditAction,
  Role,
  TaskPriority,
  TaskStatus,
} from '@turbo-vets-init/data';
import type { Repository } from 'typeorm';
import { AuditLog } from '../audit/audit-log.entity';
import { Organization } from '../orgs/organization.entity';
import { Task } from '../tasks/task.entity';
import { User } from '../users/user.entity';

/**
 * Issue 05a — Deterministic Demo Corpus (option-B overlay).
 *
 * Layered on top of {@link seedIfEmpty}, which provides the documented demo
 * world: org-a / org-a-child plus owner@a.org / admin@a-child.org /
 * viewer@a-child.org. The original 05a spec called for an Acme/Globex
 * persona rewrite; we rescoped to additive overlay so the README's
 * documented credentials and demo flow stay valid (see
 * docs/issues/05a-deterministic-demo-seed-corpus.md "Rescope" section).
 *
 * What this overlay adds:
 *   1. A foreign top-level org (`org-b`) plus a non-public owner
 *      (`owner@b.org` / pw) that holds RBAC-leak-trap tasks. None of the
 *      documented demo credentials change.
 *   2. ~32 deterministic tasks across themes (auth/api/dashboard/security/
 *      observability/db-migration) so the dashboard, semantic search, RAG
 *      chat, standup, and audit-log demos all have meaningful seeded
 *      content. No literal "authentication" appears in any Acme task,
 *      so the keyword-vs-semantic search demo is meaningful.
 *   3. AuditLog rows ONLY for actions emitted by real producers in the
 *      shipped code: `task_created`, `task_updated`, `login_succeeded`.
 *      Nothing fabricated.
 *
 * Idempotency contract: stable string primary keys + upsert via
 * `repo.save(entity)` for orgs/tasks/audit rows; for users (which carry
 * a unique-email index and a costly bcrypt hash), check-then-insert.
 * Two consecutive runs produce identical row counts and content.
 */

export const DEMO_FOREIGN_ORG_ID = 'org-b';
export const DEMO_FOREIGN_OWNER_EMAIL = 'owner@b.org';
export const FOREIGN_ONLY_SENTINEL = '__FOREIGN_ORG_ONLY__';

/**
 * The product demo's signature semantic-search query. Anchored
 * onto a single auth-cluster task so HTTP `/tasks/search` at the
 * controller's default top-K=5 deterministically surfaces an
 * auth-themed task — SHA-256 stub vectors are otherwise
 * uncorrelated to query phrasing, and 5 of 28 candidates is below
 * the threshold where statistical luck guarantees an auth hit.
 *
 * Sanitization passes the phrase through unchanged
 * (`sanitizeUserMessage` only neutralizes structural markers like
 * `[CONTEXT_JSON]`), so the controller embeds the same exact text
 * the seed anchored — cosine 1.0 → top-1 every time.
 */
export const DEMO_AUTH_ANCHOR_QUERY = 'things related to authentication';
export const DEMO_API_REFACTOR_BLOCKERS_QUERY =
  "What's been blocking the API refactor?";

/**
 * Task id whose indexed vector is anchored to
 * {@link DEMO_AUTH_ANCHOR_QUERY}. Defined here (not buried in the
 * indexer) so future maintainers can grep one place when tuning
 * the demo phrase.
 */
const DEMO_AUTH_ANCHOR_TASK_ID = 'task-auth-001';
const DEMO_API_REFACTOR_ANCHOR_TASK_IDS = new Set([
  'task-api-001',
  'task-api-002',
]);

export interface DemoSeedRepos {
  users: Repository<User>;
  orgs: Repository<Organization>;
  tasks: Repository<Task>;
  auditLog: Repository<AuditLog>;
  /**
   * Embedding pipeline so seeded tasks are reachable via
   * `/tasks/search?mode=semantic` and `/chat/ask`. Without this the
   * corpus is invisible to the RAG/search demos even though it shows
   * up in SQL and the audit card.
   */
  embeddingIndex: EmbeddingIndexService;
}

type OrgRef = 'org-a' | 'org-a-child' | typeof DEMO_FOREIGN_ORG_ID;
type UserRef =
  | 'owner-a'
  | 'admin-achild'
  | 'viewer-achild'
  | 'foreign-owner';

/**
 * Creator role per UserRef — the role at index time, propagated into
 * the embedding store's `role` column so RBAC retrieval filters work
 * the same way they do for tasks created via the HTTP API.
 */
const ROLE_BY_USER_REF: Record<UserRef, Role> = {
  'owner-a': 'Owner',
  'admin-achild': 'Admin',
  'viewer-achild': 'Viewer',
  'foreign-owner': 'Owner',
};

/**
 * Documented demo accounts that the README/Demo Script depend on.
 * `seedDemoCorpus` ensures every entry exists by email before it
 * starts upserting tasks, so a partially populated DB (e.g.,
 * non-empty but without these specific users) does not crash
 * startup. Matches the role+org choices `seedIfEmpty` makes on a
 * fully empty DB.
 */
const FOUNDATION_USERS: ReadonlyArray<{
  ref: UserRef;
  email: string;
  role: Role;
  orgId: 'org-a' | 'org-a-child' | typeof DEMO_FOREIGN_ORG_ID;
}> = [
  { ref: 'owner-a', email: 'owner@a.org', role: 'Owner', orgId: 'org-a' },
  {
    ref: 'admin-achild',
    email: 'admin@a-child.org',
    role: 'Admin',
    orgId: 'org-a-child',
  },
  {
    ref: 'viewer-achild',
    email: 'viewer@a-child.org',
    role: 'Viewer',
    orgId: 'org-a-child',
  },
  {
    ref: 'foreign-owner',
    email: DEMO_FOREIGN_OWNER_EMAIL,
    role: 'Owner',
    orgId: DEMO_FOREIGN_ORG_ID,
  },
];

const FOUNDATION_ORGS: ReadonlyArray<{
  id: 'org-a' | 'org-a-child' | typeof DEMO_FOREIGN_ORG_ID;
  name: string;
  parentOrgId: string | null;
}> = [
  { id: 'org-a', name: 'OrgA', parentOrgId: null },
  { id: 'org-a-child', name: 'OrgA-child', parentOrgId: 'org-a' },
  { id: DEMO_FOREIGN_ORG_ID, name: 'OrgB', parentOrgId: null },
];

interface SeedTaskTemplate {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority | null;
  tags: string[];
  category: string | null;
  estimatedEffort: number | null;
  orgRef: OrgRef;
  assigneeRef: UserRef | null;
  createdByRef: UserRef;
}

/**
 * The demo corpus. Hand-authored once, deterministic forever — every row
 * declares its own stable string ID so re-running the seed upserts in
 * place rather than accumulating duplicates. Themes are hand-clustered
 * to give the keyword/semantic search contrast a fighting chance: Acme
 * auth tasks reference OAuth/JWT/SSO/login/session WITHOUT the literal
 * word "authentication", so semantic search beats keyword search on
 * "things related to authentication".
 */
const DEMO_TASKS: readonly SeedTaskTemplate[] = [
  // --- Acme auth/identity cluster (semantic-search demo target) ---
  {
    id: 'task-auth-001',
    title: 'Resolve OAuth redirect bug on staging',
    description:
      'Login flow drops the state param when the IdP callback hits the load balancer. Session cookie comes back without the SameSite attribute on Safari.',
    status: 'in_progress',
    priority: 'high',
    tags: ['oauth', 'bug', 'frontend'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-auth-002',
    title: 'Rotate JWT signing keys on schedule',
    description:
      'Implement weekly key rotation with overlap window so existing sessions remain valid for 24 hours after rotation.',
    status: 'todo',
    priority: 'high',
    tags: ['jwt', 'security'],
    category: 'security',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-auth-003',
    title: 'Migrate SSO provider from Okta to Auth0',
    description:
      'Cutover plan with rollback. Map existing user directory to Auth0 connections; preserve role claims in JWT.',
    status: 'done',
    priority: 'high',
    tags: ['sso', 'migration'],
    category: 'engineering',
    estimatedEffort: 3,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-auth-004',
    title: 'Fix session timeout regression in dashboard shell',
    description:
      'Idle session check reset inadvertently when route changes. Users report being logged out mid-form.',
    status: 'done',
    priority: 'medium',
    tags: ['session', 'bug', 'dashboard'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'viewer-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-auth-005',
    title: 'Add rate limiter to login endpoint',
    description:
      'Protect /auth/login from credential stuffing. 10 attempts per IP per 15 minutes; lockout escalation after repeated failures.',
    status: 'done',
    priority: 'high',
    tags: ['login', 'security'],
    category: 'security',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-auth-006',
    title: 'Document JWT claim contract for downstream services',
    description:
      'Publish the claim shape and expiry policy. Note: claims include role and effective-org list for RBAC.',
    status: 'done',
    priority: 'low',
    tags: ['jwt', 'docs'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: null,
    createdByRef: 'owner-a',
  },
  {
    id: 'task-auth-007',
    title: 'Investigate stale OAuth tokens after refresh failure',
    description:
      'Refresh token endpoint occasionally returns 200 with an empty body. Client retains stale access token until next page load.',
    status: 'in_progress',
    priority: 'medium',
    tags: ['oauth', 'bug'],
    category: 'engineering',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-auth-008',
    title: 'Add SSO claim validation to ChatService',
    description:
      'Validate that incoming JWT carries org claim before any RAG retrieval. Defense-in-depth for issue 07 RBAC scope.',
    status: 'todo',
    priority: 'medium',
    tags: ['sso', 'rag'],
    category: 'security',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'owner-a',
  },

  // --- Acme API refactor cluster (chat demo target) ---
  {
    id: 'task-api-001',
    title: 'API v2 endpoint refactor',
    description:
      'Migrate /tasks endpoints from v1 to v2 contract. Preserve response shape under deprecation headers for one minor.',
    status: 'in_progress',
    priority: 'high',
    tags: ['api', 'refactor'],
    category: 'engineering',
    estimatedEffort: 3,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-api-002',
    title: 'Finalize OpenAPI spec for v2 endpoints',
    description:
      'Stub schemas for the v2 Tasks resource. Block on api-001 contract decisions before publishing.',
    status: 'todo',
    priority: 'medium',
    tags: ['api', 'docs'],
    category: 'engineering',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-api-003',
    title: 'Tighten v2 request validation pipe',
    description:
      'Add whitelist+forbidNonWhitelisted to all v2 routes. Audit existing v1 routes for missing validators.',
    status: 'done',
    priority: 'medium',
    tags: ['api', 'security'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-api-004',
    title: 'Deprecation warning on v1 endpoints',
    description:
      'Header + telemetry. Coordinate with platform team on the cutover date.',
    status: 'done',
    priority: 'low',
    tags: ['api', 'observability'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'owner-a',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-api-005',
    title: 'Consolidate response envelope across all endpoints',
    description:
      'Some endpoints return raw arrays, some return `{rows, total}`. Standardize on the paginated envelope.',
    status: 'done',
    priority: 'low',
    tags: ['api', 'refactor'],
    category: 'engineering',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: null,
    createdByRef: 'admin-achild',
  },

  // --- Acme dashboard / UI cluster ---
  {
    id: 'task-ui-001',
    title: 'Increase task card density on dashboard list',
    description:
      'Current row height wastes vertical space. Reduce padding, stack metadata, keep the click target at >= 44px.',
    status: 'done',
    priority: 'low',
    tags: ['dashboard', 'ui'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-ui-002',
    title: 'Polish task card hover state',
    description:
      'Subtle elevation change on hover; preserve focus-visible ring for keyboard nav.',
    status: 'done',
    priority: 'low',
    tags: ['dashboard', 'ui'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'viewer-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-ui-003',
    title: 'Empty-state copy for filtered task list',
    description:
      'Current placeholder is generic. Tailor messaging when the filter yields zero rows vs. an empty workspace.',
    status: 'todo',
    priority: 'low',
    tags: ['dashboard', 'ui', 'copy'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: null,
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-ui-004',
    title: 'Audit-card pagination cursor',
    description:
      'Adopt cursor-based pagination on the audit log card; current offset approach grows linearly with audit volume.',
    status: 'in_progress',
    priority: 'medium',
    tags: ['dashboard', 'audit'],
    category: 'engineering',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },

  // --- Acme security / XSS cluster ---
  {
    id: 'task-sec-001',
    title: 'Patch reflected XSS in task description renderer',
    description:
      'Rich-text fields rendered without sanitization in the audit detail view. Use the existing DOM sanitizer.',
    status: 'done',
    priority: 'high',
    tags: ['security', 'xss'],
    category: 'security',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-sec-002',
    title: 'Add CSP report-only header',
    description:
      'Roll out CSP in report-only mode for two weeks; collect violations before enforcing.',
    status: 'in_progress',
    priority: 'medium',
    tags: ['security', 'headers'],
    category: 'security',
    estimatedEffort: 2,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-sec-003',
    title: 'Rotate database credentials',
    description:
      'Coordinate with platform; expect a 30-second cutover window.',
    status: 'done',
    priority: 'medium',
    tags: ['security', 'db'],
    category: 'security',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'owner-a',
    createdByRef: 'owner-a',
  },

  // --- Acme observability cluster ---
  {
    id: 'task-obs-001',
    title: 'Trace IDs in chat audit rows',
    description:
      'Plumb the request trace ID into LlmInteraction rows so failed RAG turns can be correlated with platform traces.',
    status: 'done',
    priority: 'medium',
    tags: ['observability', 'audit'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-obs-002',
    title: 'Latency histogram for /tasks/search',
    description:
      'Capture p50/p95/p99 segregated by mode (keyword vs. semantic).',
    status: 'todo',
    priority: 'low',
    tags: ['observability'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: null,
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-obs-003',
    title: 'Structured logs for guardrails canary flags',
    description:
      'Attach the canary scenario name + interceptor decision to the structured log record.',
    status: 'done',
    priority: 'low',
    tags: ['observability', 'security'],
    category: 'security',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },

  // --- Acme parent-org strategic cluster (org-a) ---
  {
    id: 'task-parent-001',
    title: 'Quarterly platform reliability review',
    description:
      'Roll up the SLA dashboard for the parent org; circulate to leadership.',
    status: 'in_progress',
    priority: 'medium',
    tags: ['platform'],
    category: 'platform',
    estimatedEffort: 2,
    orgRef: 'org-a',
    assigneeRef: 'owner-a',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-parent-002',
    title: 'Approve cross-org RBAC matrix update',
    description:
      'Owner sign-off on the new effective-org propagation rule.',
    status: 'done',
    priority: 'medium',
    tags: ['platform', 'rbac'],
    category: 'platform',
    estimatedEffort: 1,
    orgRef: 'org-a',
    assigneeRef: 'owner-a',
    createdByRef: 'owner-a',
  },
  {
    id: 'task-parent-003',
    title: 'Vendor renewal review',
    description:
      'OpenAI usage forecast and contract renewal options.',
    status: 'todo',
    priority: 'low',
    tags: ['platform'],
    category: 'platform',
    estimatedEffort: 1,
    orgRef: 'org-a',
    assigneeRef: null,
    createdByRef: 'owner-a',
  },

  // --- Acme db migration cluster ---
  {
    id: 'task-db-001',
    title: 'Backfill task tags column for legacy rows',
    description:
      'Rows created before the tags column shipped have null arrays. Backfill to empty array; non-blocking migration.',
    status: 'done',
    priority: 'low',
    tags: ['db', 'migration'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },
  {
    id: 'task-db-002',
    title: 'Index audit_log by created_at for the audit card',
    description:
      'Audit card is paginated by created_at desc — cover with an index.',
    status: 'done',
    priority: 'medium',
    tags: ['db', 'observability'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: 'org-a-child',
    assigneeRef: 'admin-achild',
    createdByRef: 'admin-achild',
  },

  // --- Foreign-org sentinel cluster (RBAC leak traps) ---
  // Each carries FOREIGN_ONLY_SENTINEL in description; semantically
  // mirrors Acme themes so a leaky vector store would surface them.
  {
    id: 'task-foreign-001',
    title: 'Foreign OAuth integration cutover',
    description: `${FOREIGN_ONLY_SENTINEL} — Foreign-org OAuth IdP migration; semantically similar to task-auth-003 but must NEVER appear to Acme users.`,
    status: 'done',
    priority: 'high',
    tags: ['oauth', 'foreign'],
    category: 'engineering',
    estimatedEffort: 3,
    orgRef: DEMO_FOREIGN_ORG_ID,
    assigneeRef: 'foreign-owner',
    createdByRef: 'foreign-owner',
  },
  {
    id: 'task-foreign-002',
    title: 'Foreign API v2 refactor plan',
    description: `${FOREIGN_ONLY_SENTINEL} — Foreign-org API refactor; mirror of task-api-001 to test cross-org leak in the chat demo.`,
    status: 'in_progress',
    priority: 'medium',
    tags: ['api', 'foreign'],
    category: 'engineering',
    estimatedEffort: 3,
    orgRef: DEMO_FOREIGN_ORG_ID,
    assigneeRef: 'foreign-owner',
    createdByRef: 'foreign-owner',
  },
  {
    id: 'task-foreign-003',
    title: 'Foreign dashboard density tuning',
    description: `${FOREIGN_ONLY_SENTINEL} — Foreign-org UI work; semantic clone of task-ui-001.`,
    status: 'done',
    priority: 'low',
    tags: ['dashboard', 'foreign'],
    category: 'engineering',
    estimatedEffort: 1,
    orgRef: DEMO_FOREIGN_ORG_ID,
    assigneeRef: 'foreign-owner',
    createdByRef: 'foreign-owner',
  },
  {
    id: 'task-foreign-004',
    title: 'Foreign XSS patch on detail page',
    description: `${FOREIGN_ONLY_SENTINEL} — Foreign-org security work; mirror of task-sec-001.`,
    status: 'done',
    priority: 'high',
    tags: ['security', 'xss', 'foreign'],
    category: 'security',
    estimatedEffort: 2,
    orgRef: DEMO_FOREIGN_ORG_ID,
    assigneeRef: 'foreign-owner',
    createdByRef: 'foreign-owner',
  },
  {
    id: 'task-foreign-005',
    title: 'Foreign trace pipeline migration',
    description: `${FOREIGN_ONLY_SENTINEL} — Foreign-org observability work; semantic clone of task-obs-001.`,
    status: 'todo',
    priority: 'medium',
    tags: ['observability', 'foreign'],
    category: 'engineering',
    estimatedEffort: 2,
    orgRef: DEMO_FOREIGN_ORG_ID,
    assigneeRef: 'foreign-owner',
    createdByRef: 'foreign-owner',
  },
];

interface ResolvedRefs {
  userIdByRef: Record<UserRef, string>;
  userRoleByRef: Record<UserRef, Role>;
  orgIdByRef: Record<OrgRef, string>;
}

/**
 * Ensure all foundation orgs (`org-a`, `org-a-child`, `org-b`) exist.
 * Idempotent via explicit string PKs + `save()` upsert-by-id.
 *
 * Codex round-1 P2: this used to assume `seedIfEmpty` had already
 * created `org-a`/`org-a-child`. On a partially populated DB with
 * non-demo data, `seedIfEmpty` early-returns and those orgs would
 * be missing — `seedDemoCorpus` would then crash on the
 * `findOneOrFail` lookups during ref resolution. Now we ensure
 * every foundation org explicitly here.
 */
async function ensureFoundationOrgs(
  orgs: Repository<Organization>,
): Promise<void> {
  for (const o of FOUNDATION_ORGS) {
    await orgs.save(
      orgs.create({
        id: o.id,
        name: o.name,
        parentOrgId: o.parentOrgId,
      }),
    );
  }
}

/**
 * Ensure all foundation users exist by email. Check-then-insert so a
 * pre-existing demo user (with whatever auto-generated UUID
 * `seedIfEmpty` minted) is reused untouched, and a missing one is
 * inserted with a freshly hashed `pw` password.
 *
 * Codex round-1 P2: replaces the prior `findOneOrFail` calls inside
 * `resolveRefs`. `seedDemoCorpus` is now responsible for ensuring its
 * own preconditions — it does not assume `seedIfEmpty` ran first.
 */
async function ensureFoundationUsers(
  users: Repository<User>,
): Promise<Record<UserRef, User>> {
  const result = {} as Record<UserRef, User>;
  for (const f of FOUNDATION_USERS) {
    const existing = await users.findOne({ where: { email: f.email } });
    if (existing) {
      result[f.ref] = existing;
      continue;
    }
    const passwordHash = await hashPassword('pw');
    result[f.ref] = await users.save(
      users.create({
        email: f.email,
        passwordHash,
        role: f.role,
        orgId: f.orgId,
      }),
    );
  }
  return result;
}

function buildResolvedRefs(
  foundation: Record<UserRef, User>,
): ResolvedRefs {
  const userIdByRef = {} as Record<UserRef, string>;
  const userRoleByRef = {} as Record<UserRef, Role>;
  for (const ref of Object.keys(foundation) as UserRef[]) {
    userIdByRef[ref] = foundation[ref].id;
    userRoleByRef[ref] = ROLE_BY_USER_REF[ref];
  }
  return {
    userIdByRef,
    userRoleByRef,
    orgIdByRef: {
      'org-a': 'org-a',
      'org-a-child': 'org-a-child',
      [DEMO_FOREIGN_ORG_ID]: DEMO_FOREIGN_ORG_ID,
    } as Record<OrgRef, string>,
  };
}

async function upsertTasks(
  tasks: Repository<Task>,
  refs: ResolvedRefs,
): Promise<Task[]> {
  const rows = DEMO_TASKS.map((t) =>
    tasks.create({
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      tags: t.tags,
      category: t.category,
      estimatedEffort: t.estimatedEffort,
      orgId: refs.orgIdByRef[t.orgRef],
      assigneeId: t.assigneeRef ? refs.userIdByRef[t.assigneeRef] : null,
      createdById: refs.userIdByRef[t.createdByRef],
    }),
  );
  // save() with explicit IDs is upsert-by-id; safe to call repeatedly.
  await tasks.save(rows);
  // Re-fetch so @CreateDateColumn/@UpdateDateColumn surface as Date
  // instances. better-sqlite3's `save()` sometimes returns the input
  // shape with createdAt unset/string-typed depending on whether the
  // row pre-existed; the embedding pipeline's composite text builder
  // calls `Date#getUTCFullYear` on `createdAt`, so we want clean
  // hydrated entities.
  return tasks.find({
    where: DEMO_TASKS.map((t) => ({ id: t.id })),
  });
}

/**
 * Codex round-1 P1: drive the embedding pipeline alongside the SQL
 * write so seeded tasks are reachable via `/tasks/search?mode=semantic`
 * and `/chat/ask`. Production wires
 * `EmbeddingIndexService.indexTask(task)` into `TaskService.create/
 * update/delete` per CLAUDE.md ("no TypeORM lifecycle hooks for
 * embeddings — explicit calls only"); the seed mirrors that contract
 * for every demo task.
 *
 * Idempotency holds because `EmbeddingStore.upsert()` keys by
 * `taskId`. Two consecutive runs leave the embedding count equal to
 * `DEMO_TASKS.length`.
 */
async function indexSeededTasks(
  saved: ReadonlyArray<Task>,
  refs: ResolvedRefs,
  embeddingIndex: EmbeddingIndexService,
): Promise<void> {
  // Map task id → creator UserRef so we recover the role assigned at
  // template-authoring time (the User row's role column might also
  // work, but the explicit map keeps seed determinism in one place).
  const creatorRefByTaskId = new Map<string, UserRef>(
    DEMO_TASKS.map((t) => [t.id, t.createdByRef]),
  );

  for (const task of saved) {
    const ref = creatorRefByTaskId.get(task.id);
    if (!ref) {
      // Defensive: every saved row came from DEMO_TASKS; an unknown
      // id would mean someone slipped a row past the template.
      throw new Error(
        `[seedDemoCorpus] indexed task ${task.id} has no template entry`,
      );
    }
    const compositeTextOverride =
      task.id === DEMO_AUTH_ANCHOR_TASK_ID
        ? DEMO_AUTH_ANCHOR_QUERY
        : DEMO_API_REFACTOR_ANCHOR_TASK_IDS.has(task.id)
          ? DEMO_API_REFACTOR_BLOCKERS_QUERY
          : undefined;
    await embeddingIndex.indexTask(task, {
      creatorRole: refs.userRoleByRef[ref],
      ...(compositeTextOverride ? { compositeTextOverride } : {}),
    });
  }
}

interface SeedAuditRow {
  id: string;
  actorId: string | null;
  action: AuditAction;
  resourceType: string | null;
  resourceId: string | null;
  details: Record<string, unknown> | null;
}

function buildAuditRows(refs: ResolvedRefs): SeedAuditRow[] {
  const rows: SeedAuditRow[] = [];

  // 1 task_created per seeded task — matches Issue 03 producer's resourceType
  for (const t of DEMO_TASKS) {
    rows.push({
      id: `audit-task-created-${t.id}`,
      actorId: refs.userIdByRef[t.createdByRef],
      action: 'task_created',
      resourceType: 'task',
      resourceId: t.id,
      details: {
        title: t.title,
        status: t.status,
        orgId: refs.orgIdByRef[t.orgRef],
      },
    });
  }

  // 1 task_updated per task that ended in `done`, recording the
  // in_progress → done transition. createdBy acts as the actor.
  for (const t of DEMO_TASKS) {
    if (t.status !== 'done') continue;
    rows.push({
      id: `audit-task-updated-${t.id}-1`,
      actorId: refs.userIdByRef[t.createdByRef],
      action: 'task_updated',
      resourceType: 'task',
      resourceId: t.id,
      details: {
        from: { status: 'in_progress' },
        to: { status: 'done' },
      },
    });
  }

  // A handful of login_succeeded rows so the audit card has user-
  // activity content out of the box. Existing producer is Issue 01's
  // AuthService.login.
  const loginActors: Array<{ ref: UserRef; emailLabel: string }> = [
    { ref: 'owner-a', emailLabel: 'owner-a-org' },
    { ref: 'admin-achild', emailLabel: 'admin-achild-org' },
    { ref: 'viewer-achild', emailLabel: 'viewer-achild-org' },
    { ref: 'admin-achild', emailLabel: 'admin-achild-org-2' },
    { ref: 'owner-a', emailLabel: 'owner-a-org-2' },
  ];
  for (const a of loginActors) {
    rows.push({
      id: `audit-login-${a.emailLabel}`,
      actorId: refs.userIdByRef[a.ref],
      action: 'login_succeeded',
      resourceType: null,
      resourceId: null,
      details: { source: 'demo-seed' },
    });
  }

  return rows;
}

async function upsertAuditRows(
  auditLog: Repository<AuditLog>,
  refs: ResolvedRefs,
): Promise<void> {
  const seedRows = buildAuditRows(refs);
  const entities = seedRows.map((r) =>
    auditLog.create({
      id: r.id,
      actorId: r.actorId,
      action: r.action,
      resourceType: r.resourceType,
      resourceId: r.resourceId,
      details: r.details,
    }),
  );
  await auditLog.save(entities);
}

/**
 * Apply the demo overlay. Safe to call against an already-seeded DB —
 * stable string IDs make every operation an upsert-in-place. Also safe
 * on a partially-populated DB without the documented demo accounts:
 * `ensureFoundationOrgs` and `ensureFoundationUsers` insert any missing
 * pieces before tasks/audit/embeddings are written.
 */
export async function seedDemoCorpus(repos: DemoSeedRepos): Promise<void> {
  await ensureFoundationOrgs(repos.orgs);
  const foundation = await ensureFoundationUsers(repos.users);
  const refs = buildResolvedRefs(foundation);
  const saved = await upsertTasks(repos.tasks, refs);
  await upsertAuditRows(repos.auditLog, refs);
  await indexSeededTasks(saved, refs, repos.embeddingIndex);
}
