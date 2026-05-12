import 'reflect-metadata';
import { DataSource, Repository } from 'typeorm';
import { TaskEmbedding } from './task-embedding.entity';

describe('TaskEmbedding entity (TypeORM persistence)', () => {
  let ds: DataSource;
  let repo: Repository<TaskEmbedding>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [TaskEmbedding],
      synchronize: true,
    });
    await ds.initialize();
    repo = ds.getRepository(TaskEmbedding);
  });

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
  });

  it('persists a row with taskId as the PK and a JSON vector blob, returns updatedAt', async () => {
    const saved = await repo.save(
      repo.create({
        taskId: 't-1',
        orgId: 'org-a',
        role: 'Owner',
        assigneeId: 'u-jane',
        vector: [0.1, 0.2, 0.3],
      }),
    );
    expect(saved.taskId).toBe('t-1');
    expect(saved.vector).toEqual([0.1, 0.2, 0.3]);
    expect(saved.updatedAt).toBeInstanceOf(Date);
  });

  it('upsert by PK replaces the row instead of creating a duplicate', async () => {
    await repo.save(
      repo.create({
        taskId: 't-2',
        orgId: 'org-a',
        role: 'Admin',
        assigneeId: null,
        vector: [1, 2, 3],
      }),
    );
    await repo.save(
      repo.create({
        taskId: 't-2',
        orgId: 'org-a',
        role: 'Admin',
        assigneeId: 'u-new',
        vector: [9, 9, 9],
      }),
    );
    const all = await repo.find({ where: { taskId: 't-2' } });
    expect(all).toHaveLength(1);
    expect(all[0].vector).toEqual([9, 9, 9]);
    expect(all[0].assigneeId).toBe('u-new');
  });

  it('allows assigneeId to be null', async () => {
    const saved = await repo.save(
      repo.create({
        taskId: 't-3',
        orgId: 'org-b',
        role: 'Viewer',
        assigneeId: null,
        vector: [],
      }),
    );
    expect(saved.assigneeId).toBeNull();
  });
});
