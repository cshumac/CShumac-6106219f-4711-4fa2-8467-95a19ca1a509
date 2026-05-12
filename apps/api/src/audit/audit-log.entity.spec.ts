import 'reflect-metadata';
import { DataSource, Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';

describe('AuditLog entity (TypeORM)', () => {
  let ds: DataSource;
  let repo: Repository<AuditLog>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [AuditLog],
      synchronize: true,
    });
    await ds.initialize();
    repo = ds.getRepository(AuditLog);
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
  });

  it('persists a minimal row, generating id and createdAt automatically', async () => {
    const saved = await repo.save(
      repo.create({
        actorId: 'u-1',
        action: 'login_succeeded',
        resourceType: null,
        resourceId: null,
        details: null,
      }),
    );
    expect(saved.id).toEqual(expect.any(String));
    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.actorId).toBe('u-1');
    expect(saved.action).toBe('login_succeeded');
    expect(saved.resourceType).toBeNull();
    expect(saved.resourceId).toBeNull();
  });

  it('persists a JSON details payload and reads it back as a structured object', async () => {
    const saved = await repo.save(
      repo.create({
        actorId: 'u-1',
        action: 'task_created',
        resourceType: 'task',
        resourceId: 't-1',
        details: { taskId: 't-1', orgId: 'org-a' },
      }),
    );
    const found = await repo.findOne({ where: { id: saved.id } });
    expect(found?.details).toEqual({ taskId: 't-1', orgId: 'org-a' });
    expect(found?.resourceType).toBe('task');
    expect(found?.resourceId).toBe('t-1');
  });

  it('allows actorId to be null (failed login for an unknown email has no actor)', async () => {
    const saved = await repo.save(
      repo.create({
        actorId: null,
        action: 'login_failed',
        resourceType: null,
        resourceId: null,
        details: { attemptedEmail: 'ghost@a.org' },
      }),
    );
    expect(saved.actorId).toBeNull();
    expect((saved.details as { attemptedEmail: string }).attemptedEmail).toBe(
      'ghost@a.org',
    );
  });

  it('orders by createdAt-desc when listing rows (audit feed semantics)', async () => {
    // The entity itself doesn't enforce ordering — this test documents
    // that createdAt is queryable as a sortable column. Ordering is
    // applied at the query layer (DbAuditLogger.list).
    const first = await repo.save(
      repo.create({
        actorId: 'u-1',
        action: 'login_succeeded',
        resourceType: null,
        resourceId: null,
        details: null,
      }),
    );
    // Tiny delay to guarantee a strictly later createdAt on a clock with
    // millisecond granularity.
    await new Promise((r) => setTimeout(r, 5));
    const second = await repo.save(
      repo.create({
        actorId: 'u-1',
        action: 'task_created',
        resourceType: 'task',
        resourceId: 't-2',
        details: { taskId: 't-2', orgId: 'org-a' },
      }),
    );
    const desc = await repo.find({ order: { createdAt: 'DESC' } });
    const idsDesc = desc.map((r) => r.id);
    expect(idsDesc.indexOf(second.id)).toBeLessThan(idsDesc.indexOf(first.id));
  });
});
