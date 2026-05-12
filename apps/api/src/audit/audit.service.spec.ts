import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { AuditLogQuery } from '@turbo-vets-init/data';
import { AuditLog } from './audit-log.entity';
import { DbAuditLogger } from './audit.service';

type RepoMock = {
  create: jest.Mock;
  save: jest.Mock;
  findAndCount: jest.Mock;
};

function freshRepo(): RepoMock {
  return {
    create: jest.fn((input) => ({ ...input })),
    save: jest.fn(async (input) => ({
      id: 'a-mock',
      createdAt: new Date('2026-05-04T00:00:00Z'),
      ...input,
    })),
    findAndCount: jest.fn(async () => [[], 0]),
  };
}

async function buildService(repo: RepoMock): Promise<DbAuditLogger> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      DbAuditLogger,
      { provide: getRepositoryToken(AuditLog), useValue: repo },
    ],
  }).compile();
  return moduleRef.get(DbAuditLogger);
}

describe('DbAuditLogger.log() — write path', () => {
  let repo: RepoMock;
  let logger: DbAuditLogger;

  beforeEach(async () => {
    repo = freshRepo();
    logger = await buildService(repo);
  });

  it('inserts a row mapping userId -> actorId and forwarding action verbatim', async () => {
    await logger.log({
      action: 'login_succeeded',
      userId: 'u-1',
      email: 'owner@a.org',
    });
    const created = repo.create.mock.calls[0][0];
    expect(created.action).toBe('login_succeeded');
    expect(created.actorId).toBe('u-1');
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('writes actorId=null when no userId is supplied (e.g., failed login for unknown email)', async () => {
    await logger.log({
      action: 'login_failed',
      email: 'ghost@a.org',
      details: { attemptedEmail: 'ghost@a.org' },
    });
    const created = repo.create.mock.calls[0][0];
    expect(created.actorId).toBeNull();
  });

  it('extracts resourceType="task" + resourceId from details.taskId for task_* actions', async () => {
    await logger.log({
      action: 'task_created',
      userId: 'u-1',
      email: 'owner@a.org',
      details: { taskId: 't-1', orgId: 'org-a' },
    });
    const created = repo.create.mock.calls[0][0];
    expect(created.resourceType).toBe('task');
    expect(created.resourceId).toBe('t-1');
  });

  it('extracts resourceType + resourceId from details for scope_check_denied (TaskService cross-org path passes them in details)', async () => {
    await logger.log({
      action: 'scope_check_denied',
      userId: 'u-1',
      email: 'admin@a-child.org',
      details: {
        resourceType: 'task',
        resourceId: 't-99',
        taskOrgId: 'org-a',
        effectiveOrgIds: ['org-a-child'],
      },
    });
    const created = repo.create.mock.calls[0][0];
    expect(created.resourceType).toBe('task');
    expect(created.resourceId).toBe('t-99');
  });

  it('writes resourceType=null + resourceId=null for scope_check_denied paths that lack a resource (RolesGuard role-only check)', async () => {
    await logger.log({
      action: 'scope_check_denied',
      userId: 'u-2',
      email: 'viewer@a-child.org',
      details: {
        requiredRoles: ['Owner', 'Admin'],
        actualRole: 'Viewer',
      },
    });
    const created = repo.create.mock.calls[0][0];
    expect(created.resourceType).toBeNull();
    expect(created.resourceId).toBeNull();
  });

  it('truncates every string in details to 500 chars (security: no full LLM bodies / long payloads)', async () => {
    const long = 'x'.repeat(2000);
    await logger.log({
      action: 'llm_canary_flagged',
      userId: 'u-1',
      email: 'owner@a.org',
      details: { message: long, nested: { other: long } },
    });
    const created = repo.create.mock.calls[0][0];
    expect((created.details as { message: string }).message).toHaveLength(500);
    expect((created.details as { nested: { other: string } }).nested.other).toHaveLength(500);
  });

  it('NEVER writes password/passwordHash/JWT-bearing keys into details (defense in depth — strips them before insert)', async () => {
    await logger.log({
      action: 'login_failed',
      email: 'owner@a.org',
      details: {
        attemptedEmail: 'owner@a.org',
        // these MUST NOT survive the writer
        password: 'super-secret-attempt',
        passwordHash: '$2b$10$abcd',
        token: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      },
    });
    const created = repo.create.mock.calls[0][0];
    const serialized = JSON.stringify(created.details);
    expect(serialized).not.toContain('super-secret-attempt');
    expect(serialized).not.toContain('$2b$10$abcd');
    expect(serialized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(serialized).not.toMatch(/passwordHash/i);
    expect(serialized).not.toMatch(/"password"/i);
    // and the legit fields are kept
    expect(serialized).toContain('attemptedEmail');
  });

  it('merges entry.email into details so the audit row preserves it (AuthService passes email at top level, not inside details)', async () => {
    await logger.log({
      action: 'login_succeeded',
      userId: 'u-1',
      email: 'owner@a.org',
    });
    const created = repo.create.mock.calls[0][0];
    expect((created.details as { email: string }).email).toBe('owner@a.org');
  });

  it('writes details=null when entry.details is undefined AND entry.email is undefined (no row pollution with empty-object placeholder)', async () => {
    await logger.log({ action: 'login_succeeded', userId: 'u-1' });
    const created = repo.create.mock.calls[0][0];
    expect(created.details).toBeNull();
  });
});

describe('DbAuditLogger.list() — read path', () => {
  let repo: RepoMock;
  let logger: DbAuditLogger;

  beforeEach(async () => {
    repo = freshRepo();
    logger = await buildService(repo);
  });

  it('orders by createdAt DESC and applies the default limit/offset when query is empty', async () => {
    repo.findAndCount.mockResolvedValue([[], 0]);
    await logger.list({} as AuditLogQuery);
    const args = repo.findAndCount.mock.calls[0][0];
    expect(args.order).toEqual({ createdAt: 'DESC' });
    expect(typeof args.take).toBe('number');
    expect(args.skip).toBe(0);
  });

  it('translates filters {actorId, action} into a typeorm where clause', async () => {
    repo.findAndCount.mockResolvedValue([[], 0]);
    await logger.list({
      actorId: 'u-1',
      action: 'task_created',
    } as AuditLogQuery);
    const args = repo.findAndCount.mock.calls[0][0];
    expect(args.where).toEqual(
      expect.objectContaining({ actorId: 'u-1', action: 'task_created' }),
    );
  });

  it('translates from/to into a Between createdAt range', async () => {
    repo.findAndCount.mockResolvedValue([[], 0]);
    await logger.list({
      from: '2026-05-01T00:00:00.000Z',
      to: '2026-05-04T23:59:59.999Z',
    } as AuditLogQuery);
    const args = repo.findAndCount.mock.calls[0][0];
    // Just assert the createdAt key exists and the bounds got passed through.
    expect(args.where.createdAt).toBeDefined();
  });

  it('honors caller-supplied limit and offset', async () => {
    repo.findAndCount.mockResolvedValue([[], 0]);
    await logger.list({ limit: 10, offset: 20 } as AuditLogQuery);
    const args = repo.findAndCount.mock.calls[0][0];
    expect(args.take).toBe(10);
    expect(args.skip).toBe(20);
  });

  it('returns {rows, total, limit, offset} pagination shape', async () => {
    const fakeRow = {
      id: 'a-1',
      actorId: 'u-1',
      action: 'task_created',
      resourceType: 'task',
      resourceId: 't-1',
      details: null,
      createdAt: new Date(),
    };
    repo.findAndCount.mockResolvedValue([[fakeRow], 42]);
    const page = await logger.list({ limit: 5, offset: 0 } as AuditLogQuery);
    expect(page).toEqual(
      expect.objectContaining({
        rows: [fakeRow],
        total: 42,
        limit: 5,
        offset: 0,
      }),
    );
  });
});
