import 'reflect-metadata';
import { DataSource, Repository } from 'typeorm';
import { Task } from './task.entity';

describe('Task entity (TypeORM)', () => {
  let ds: DataSource;
  let repo: Repository<Task>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [Task],
      synchronize: true,
    });
    await ds.initialize();
    repo = ds.getRepository(Task);
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
  });

  it('persists a minimal task and assigns an id, createdAt, updatedAt', async () => {
    const saved = await repo.save(
      repo.create({
        title: 'Wire up RBAC for /tasks',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a',
        createdById: 'u-1',
      }),
    );
    expect(saved.id).toEqual(expect.any(String));
    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.updatedAt).toBeInstanceOf(Date);
    expect(saved.orgId).toBe('org-a');
    expect(saved.createdById).toBe('u-1');
    expect(saved.status).toBe('todo');
  });

  it('persists JSON tags and reads them back as a string[]', async () => {
    const saved = await repo.save(
      repo.create({
        title: 'Task with tags',
        description: null,
        category: 'security',
        priority: 'high',
        tags: ['backend', 'urgent'],
        estimatedEffort: 4,
        status: 'in_progress',
        assigneeId: 'u-2',
        orgId: 'org-a',
        createdById: 'u-1',
      }),
    );
    expect(saved.tags).toEqual(['backend', 'urgent']);
    expect(saved.priority).toBe('high');
    expect(saved.estimatedEffort).toBe(4);
  });

  it('exposes an orgId index-friendly query (read by orgId)', async () => {
    const before = await repo.count({ where: { orgId: 'org-z' } });
    await repo.save(
      repo.create({
        title: 'Org Z task',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-z',
        createdById: 'u-7',
      }),
    );
    const after = await repo.find({ where: { orgId: 'org-z' } });
    expect(after).toHaveLength(before + 1);
  });
});
