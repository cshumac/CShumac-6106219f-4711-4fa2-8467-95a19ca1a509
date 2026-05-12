import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { EmbeddingStore } from '@turbo-vets-init/ai';
import type { Repository } from 'typeorm';
import { DbBackedVectorStore } from './db-backed-vector-store';
import { TaskEmbedding } from './task-embedding.entity';

describe('DbBackedVectorStore (write-through + in-memory mirror)', () => {
  let store: DbBackedVectorStore;
  let repo: Repository<TaskEmbedding>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [TaskEmbedding],
          synchronize: true,
        }),
        TypeOrmModule.forFeature([TaskEmbedding]),
      ],
      providers: [DbBackedVectorStore],
    }).compile();
    store = moduleRef.get(DbBackedVectorStore);
    repo = moduleRef.get<Repository<TaskEmbedding>>(
      getRepositoryToken(TaskEmbedding),
    );
  });

  it('implements the EmbeddingStore surface (upsert, delete, list, searchByVector)', () => {
    const asStore: EmbeddingStore = store; // type-level conformance
    expect(typeof asStore.upsert).toBe('function');
    expect(typeof asStore.delete).toBe('function');
    expect(typeof asStore.list).toBe('function');
    expect(typeof asStore.searchByVector).toBe('function');
  });

  it('upsert writes to both the DB and the in-memory mirror', async () => {
    await store.upsert({
      taskId: 't-1',
      orgId: 'org-a',
      role: 'Admin',
      assigneeId: 'u-x',
      vector: [0.1, 0.2, 0.3],
    });
    const dbRow = await repo.findOne({ where: { taskId: 't-1' } });
    expect(dbRow?.vector).toEqual([0.1, 0.2, 0.3]);

    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].taskId).toBe('t-1');
  });

  it('upsert REPLACES on the same taskId in both stores (no duplicates)', async () => {
    await store.upsert({
      taskId: 't-1',
      orgId: 'org-a',
      role: 'Owner',
      assigneeId: null,
      vector: [1, 1, 1],
    });
    await store.upsert({
      taskId: 't-1',
      orgId: 'org-a',
      role: 'Owner',
      assigneeId: null,
      vector: [2, 2, 2],
    });
    const dbRows = await repo.find({ where: { taskId: 't-1' } });
    expect(dbRows).toHaveLength(1);
    expect(dbRows[0].vector).toEqual([2, 2, 2]);
    const memList = await store.list();
    expect(memList).toHaveLength(1);
    expect(memList[0].vector).toEqual([2, 2, 2]);
  });

  it('delete removes from both the DB and the in-memory mirror', async () => {
    await store.upsert({
      taskId: 't-del',
      orgId: 'org-a',
      role: 'Admin',
      assigneeId: null,
      vector: [1],
    });
    await store.delete('t-del');
    expect(await repo.findOne({ where: { taskId: 't-del' } })).toBeNull();
    expect(await store.list()).toEqual([]);
  });

  it('searchByVector applies RBAC scope from the in-memory mirror (the hot path)', async () => {
    await store.upsert({
      taskId: 't-a',
      orgId: 'org-a',
      role: 'Admin',
      assigneeId: 'u-1',
      vector: [1, 0, 0],
    });
    await store.upsert({
      taskId: 't-b',
      orgId: 'org-b',
      role: 'Owner',
      assigneeId: 'u-2',
      vector: [1, 0, 0],
    });
    const matches = await store.searchByVector(
      [1, 0, 0],
      { orgIds: ['org-a'], role: 'Admin', userId: 'u-1' },
      5,
    );
    expect(matches.map((m) => m.taskId)).toEqual(['t-a']);
  });

  it('hydrate(): seeded DB rows are loaded into the in-memory mirror on module init', async () => {
    // Seed the DB directly, bypassing the store
    await repo.save(
      repo.create({
        taskId: 't-prehydrate',
        orgId: 'org-a',
        role: 'Owner',
        assigneeId: null,
        vector: [0.5, 0.5, 0.5],
      }),
    );
    // Simulate fresh boot: clear mirror, re-hydrate
    store.clearMirror();
    expect(await store.list()).toEqual([]);

    await store.onModuleInit();
    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].taskId).toBe('t-prehydrate');
    expect(list[0].vector).toEqual([0.5, 0.5, 0.5]);
  });
});
