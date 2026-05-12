import 'reflect-metadata';
import {
  type LlmAuditInterceptor,
  StandupService,
  StubLlmClient,
} from '@turbo-vets-init/ai';
import { LlmAuditInterceptor as LlmAuditInterceptorImpl } from '@turbo-vets-init/ai';
import type { AuditLogger } from '@turbo-vets-init/auth';
import type { AuthenticatedUser } from '@turbo-vets-init/data';
import type { Repository } from 'typeorm';
import { OrgLookupService } from '../orgs/org-lookup.service';
import { Task } from '../tasks/task.entity';
import { ReportsService } from './reports.service';

const FIXED_NOW = new Date('2026-05-08T13:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const OWNER_A: AuthenticatedUser = {
  userId: 'u-owner-a',
  email: 'owner@a.org',
  role: 'Owner',
  orgId: 'org-a',
};
const ADMIN_A: AuthenticatedUser = {
  userId: 'u-admin-a',
  email: 'admin@a.org',
  role: 'Admin',
  orgId: 'org-a',
};
const VIEWER_A: AuthenticatedUser = {
  userId: 'u-viewer-a',
  email: 'viewer@a.org',
  role: 'Viewer',
  orgId: 'org-a',
};

class CapturingAuditLogger implements AuditLogger {
  public entries: Array<{ action: string; details?: Record<string, unknown> }> = [];
  log(entry: { action: string; details?: Record<string, unknown> }): void {
    this.entries.push({ action: entry.action, details: entry.details });
  }
}

class CapturingInteractionSink {
  public records: Array<{
    userId: string;
    route: string;
    requestSummary: string;
    responseSummary: string;
    canaryFlagged: boolean;
    latencyMs: number;
    createdAt: Date;
  }> = [];
  async record(entry: this['records'][number]): Promise<void> {
    this.records.push(entry);
  }
}

function buildInterceptor(audit: AuditLogger): {
  interceptor: LlmAuditInterceptor;
  sink: CapturingInteractionSink;
} {
  const sink = new CapturingInteractionSink();
  const interceptor = new LlmAuditInterceptorImpl({
    canaryToken: '__CANARY_TEST__',
    interactions: sink,
    audit: { log: (entry) => audit.log(entry) },
  }) as unknown as LlmAuditInterceptor;
  return { interceptor, sink };
}

/**
 * Test double — only implements the `findChildOrgIds` surface that
 * `getEffectiveOrgIds` actually consumes. Cast through `unknown` at the
 * call site so we don't need to mock the private repository field.
 */
class FakeOrgLookup {
  constructor(private readonly children: Record<string, string[]> = {}) {}
  async findChildOrgIds(parentOrgId: string): Promise<string[]> {
    return this.children[parentOrgId] ?? [];
  }
}

interface FakeTaskRow extends Partial<Task> {
  id: string;
  title: string;
  status: 'todo' | 'in_progress' | 'done';
  tags: string[];
  orgId: string;
  assigneeId: string | null;
  updatedAt: Date;
  createdAt: Date;
}

function task(overrides: Partial<FakeTaskRow>): FakeTaskRow {
  return {
    id: overrides.id ?? 't-default',
    title: overrides.title ?? 'A task',
    status: overrides.status ?? 'in_progress',
    tags: overrides.tags ?? [],
    orgId: overrides.orgId ?? 'org-a',
    assigneeId: overrides.assigneeId ?? null,
    updatedAt: overrides.updatedAt ?? FIXED_NOW,
    createdAt: overrides.createdAt ?? FIXED_NOW,
  };
}

class FakeTaskRepo {
  constructor(private readonly rows: FakeTaskRow[]) {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async find(opts: any): Promise<FakeTaskRow[]> {
    const where = opts.where as Record<string, unknown>;
    const results: FakeTaskRow[] = [];
    for (const row of this.rows) {
      const orgIds = (where.orgId as { _value?: string[] })?._value;
      if (orgIds && !orgIds.includes(row.orgId)) continue;
      if (!orgIds && where.orgId && where.orgId !== row.orgId) continue;
      if (where.assigneeId && row.assigneeId !== where.assigneeId) continue;
      results.push(row);
    }
    return results;
  }
}

describe('ReportsService (issue 13 — stretch C)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(FIXED_NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('groups tasks into completed / started_or_updated / blocked_or_stale and feeds them to StandupService', async () => {
    const completed = task({
      id: 't-completed',
      title: 'Fix OAuth redirect bug',
      status: 'done',
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
    });
    const started = task({
      id: 't-started',
      title: 'Refactor v2 endpoints',
      status: 'in_progress',
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 5 * HOUR),
    });
    const blocked = task({
      id: 't-blocked',
      title: 'Migrate legacy DB schema',
      status: 'in_progress',
      tags: ['blocked'],
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 36 * HOUR),
    });
    const stale = task({
      id: 't-stale',
      title: 'Stuck refactor',
      status: 'in_progress',
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 30 * DAY),
    });
    const oldDone = task({
      id: 't-old-done',
      title: 'Done weeks ago',
      status: 'done',
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 30 * DAY),
    });
    const repo = new FakeTaskRepo([
      completed,
      started,
      blocked,
      stale,
      oldDone,
    ]);
    const audit = new CapturingAuditLogger();
    const { interceptor, sink } = buildInterceptor(audit);

    const standup = new StandupService(new StubLlmClient());
    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      new FakeOrgLookup() as unknown as OrgLookupService,
      standup,
      audit,
      interceptor,
    );

    const out = await svc.generate(OWNER_A);

    expect(out.markdown).toContain('## Completed in the last 24 hours');
    expect(out.markdown).toContain('Fix OAuth redirect bug');
    expect(out.markdown).toContain('## Started or updated in the last 24 hours');
    expect(out.markdown).toContain('Refactor v2 endpoints');
    expect(out.markdown).toContain('## Blocked or stale');
    expect(out.markdown).toContain('Migrate legacy DB schema');
    expect(out.markdown).toContain('Stuck refactor');
    // Out-of-window done is excluded
    expect(out.markdown).not.toContain('Done weeks ago');
    // generatedAt mirrors the server-side clock
    expect(out.generatedAt).toBe(FIXED_NOW.toISOString());
    // LlmInteraction row for the standup turn
    expect(sink.records).toHaveLength(1);
    expect(sink.records[0].route).toBe('GET /reports/standup');
    expect(sink.records[0].userId).toBe(OWNER_A.userId);
    expect(sink.records[0].canaryFlagged).toBe(false);
  });

  it('Owner sees tasks across child orgs (effective scope)', async () => {
    const inParent = task({
      id: 't-parent',
      title: 'Parent org task',
      status: 'done',
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
    });
    const inChild = task({
      id: 't-child',
      title: 'Child org task',
      status: 'done',
      orgId: 'org-a-child',
      updatedAt: new Date(FIXED_NOW.getTime() - 3 * HOUR),
    });
    const inForeign = task({
      id: 't-foreign',
      title: 'Foreign org leak trap',
      status: 'done',
      orgId: 'org-b',
      updatedAt: new Date(FIXED_NOW.getTime() - 4 * HOUR),
    });
    const repo = new FakeTaskRepo([inParent, inChild, inForeign]);
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);
    const orgLookup = new FakeOrgLookup({ 'org-a': ['org-a-child'] });

    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      orgLookup as unknown as OrgLookupService,
      new StandupService(new StubLlmClient()),
      audit,
      interceptor,
    );

    const out = await svc.generate(OWNER_A);
    expect(out.markdown).toContain('Parent org task');
    expect(out.markdown).toContain('Child org task');
    expect(out.markdown).not.toContain('Foreign org leak trap');
  });

  it('Admin sees own-org tasks only — NOT children (mirrors getEffectiveOrgIds for non-Owner)', async () => {
    const inOwn = task({
      id: 't-own',
      title: 'Own org task',
      status: 'done',
      orgId: 'org-a',
      updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
    });
    const inChild = task({
      id: 't-child',
      title: 'Child org task',
      status: 'done',
      orgId: 'org-a-child',
      updatedAt: new Date(FIXED_NOW.getTime() - 3 * HOUR),
    });
    const repo = new FakeTaskRepo([inOwn, inChild]);
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);
    const orgLookup = new FakeOrgLookup({ 'org-a': ['org-a-child'] });

    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      orgLookup as unknown as OrgLookupService,
      new StandupService(new StubLlmClient()),
      audit,
      interceptor,
    );

    const out = await svc.generate(ADMIN_A);
    expect(out.markdown).toContain('Own org task');
    expect(out.markdown).not.toContain('Child org task');
  });

  it('Viewer sees ONLY their own-assigned tasks in their own org (mirrors TaskService.list)', async () => {
    const mine = task({
      id: 't-mine',
      title: 'Assigned to viewer',
      status: 'done',
      orgId: 'org-a',
      assigneeId: VIEWER_A.userId,
      updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
    });
    const foreignSameAssignee = task({
      id: 't-foreign-same-assignee',
      title: 'Foreign org same assignee leak trap',
      status: 'done',
      orgId: 'org-b',
      assigneeId: VIEWER_A.userId,
      updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
    });
    const someoneElses = task({
      id: 't-other',
      title: "Someone else's task",
      status: 'done',
      orgId: 'org-a',
      assigneeId: 'u-other',
      updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
    });
    const repo = new FakeTaskRepo([mine, foreignSameAssignee, someoneElses]);
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);

    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      new FakeOrgLookup() as unknown as OrgLookupService,
      new StandupService(new StubLlmClient()),
      audit,
      interceptor,
    );

    const out = await svc.generate(VIEWER_A);
    expect(out.markdown).toContain('Assigned to viewer');
    expect(out.markdown).not.toContain('Foreign org same assignee leak trap');
    expect(out.markdown).not.toContain("Someone else's task");
  });

  it('renders all-empty buckets when the user has zero in-window activity (quiet day)', async () => {
    const repo = new FakeTaskRepo([]);
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);

    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      new FakeOrgLookup() as unknown as OrgLookupService,
      new StandupService(new StubLlmClient()),
      audit,
      interceptor,
    );

    const out = await svc.generate(VIEWER_A);
    expect(out.markdown).toContain('## Completed in the last 24 hours');
    expect(out.markdown).toContain('## Started or updated in the last 24 hours');
    expect(out.markdown).toContain('## Blocked or stale');
    expect((out.markdown.match(/No activity\./g) ?? []).length).toBe(3);
  });

  it('emits an LlmInteraction row tagged GET /reports/standup with the prompt version', async () => {
    const repo = new FakeTaskRepo([
      task({
        id: 't-1',
        title: 'A done task',
        status: 'done',
        orgId: 'org-a',
        updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
      }),
    ]);
    const audit = new CapturingAuditLogger();
    const { interceptor, sink } = buildInterceptor(audit);
    const standup = new StandupService(new StubLlmClient());
    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      new FakeOrgLookup() as unknown as OrgLookupService,
      standup,
      audit,
      interceptor,
    );
    await svc.generate(ADMIN_A);
    expect(sink.records).toHaveLength(1);
    expect(sink.records[0].route).toBe('GET /reports/standup');
    // Prompt + payload preview is included in the request summary so an
    // operator can reproduce the failed LLM call from the audit row.
    expect(sink.records[0].requestSummary).toContain('promptVersion=');
  });

  it('only sends task TITLES + statuses + updatedAt timestamps to the LLM (never assignee names beyond the requesting user)', async () => {
    // Wire up a spy LlmClient that records the user-message bytes we
    // hand to it. The wrapper still goes through libs/ai's StandupService,
    // which means the spy sees what the real LLM would see.
    let capturedUserMessage = '';
    const captureLlm: ConstructorParameters<typeof StandupService>[0] = {
      async chat(opts) {
        const userMsg = opts.messages.find((m) => m.role === 'user');
        capturedUserMessage = userMsg?.content ?? '';
        return { content: '## ok\nNo activity.\n' };
      },
      async *chatStream() {
        // empty stream — captureLlm only exercises the non-streaming chat() path
        yield* [];
      },
      async generateStructured() {
        return {} as never;
      },
      async embed() {
        return [];
      },
      async embedBatch() {
        return [];
      },
    };
    const repo = new FakeTaskRepo([
      task({
        id: 't-1',
        title: 'Refactor v2 endpoints',
        status: 'in_progress',
        orgId: 'org-a',
        assigneeId: 'u-someone-else',
        updatedAt: new Date(FIXED_NOW.getTime() - 2 * HOUR),
      }),
    ]);
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);
    const svc = new ReportsService(
      repo as unknown as Repository<Task>,
      new FakeOrgLookup() as unknown as OrgLookupService,
      new StandupService(captureLlm),
      audit,
      interceptor,
    );
    await svc.generate(ADMIN_A);
    expect(capturedUserMessage).toContain('Refactor v2 endpoints');
    // Per the issue's RBAC consideration: the LLM never sees raw assignee
    // user IDs or emails of OTHER users (the requesting user's identity
    // is fine; we don't include it in the payload either).
    expect(capturedUserMessage).not.toContain('u-someone-else');
    expect(capturedUserMessage).not.toContain(ADMIN_A.email);
  });
});
