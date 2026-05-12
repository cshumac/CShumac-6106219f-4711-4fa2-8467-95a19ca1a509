import type { Task } from '@turbo-vets-init/data';
import { StubLlmClient } from '../llm/stub-llm-client';
import type { EmbeddingStore } from './embedding-store';
import { EmbeddingIndexService } from './embedding-index.service';
import { InMemoryVectorStore } from './in-memory-vector-store';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Default',
    description: null,
    category: null,
    priority: null,
    tags: [],
    estimatedEffort: null,
    status: 'todo',
    assigneeId: null,
    orgId: 'org-a',
    createdById: 'u-owner',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('EmbeddingIndexService', () => {
  let store: EmbeddingStore;
  let svc: EmbeddingIndexService;

  beforeEach(() => {
    store = new InMemoryVectorStore();
    svc = new EmbeddingIndexService(new StubLlmClient(), store);
  });

  describe('indexTask', () => {
    it('inserts a record with {taskId, orgId, role, assigneeId, vector} (REQ-AI-RAG-005, REQ-AI-RAG-006)', async () => {
      const task = makeTask({
        id: 't-1',
        orgId: 'org-a',
        assigneeId: 'u-jane',
        title: 'Index me',
      });
      await svc.indexTask(task, { creatorRole: 'Admin' });
      const all = await store.list();
      expect(all).toHaveLength(1);
      expect(all[0]).toEqual(
        expect.objectContaining({
          taskId: 't-1',
          orgId: 'org-a',
          role: 'Admin',
          assigneeId: 'u-jane',
        }),
      );
      expect(all[0].vector).toHaveLength(1536);
    });

    it('re-indexing the same taskId REPLACES, never duplicates (update semantics)', async () => {
      const task = makeTask({ id: 't-1', title: 'Original' });
      await svc.indexTask(task, { creatorRole: 'Owner' });
      await svc.indexTask(
        { ...task, title: 'Renamed', updatedAt: new Date() },
        { creatorRole: 'Owner' },
      );
      const all = await store.list();
      expect(all).toHaveLength(1);
    });

    it('embeds the composite text deterministically (same task → same vector under stub)', async () => {
      const task = makeTask({ id: 't-1', title: 'Stable input' });
      await svc.indexTask(task, { creatorRole: 'Admin' });
      const v1 = (await store.list())[0].vector;
      await svc.indexTask(task, { creatorRole: 'Admin' });
      const v2 = (await store.list())[0].vector;
      expect(v1).toEqual(v2);
    });

    it('embeddings are content-sensitive — title change → different vector', async () => {
      await svc.indexTask(makeTask({ id: 't-1', title: 'A' }), {
        creatorRole: 'Admin',
      });
      const vA = (await store.list())[0].vector;
      await svc.indexTask(makeTask({ id: 't-1', title: 'B' }), {
        creatorRole: 'Admin',
      });
      const vB = (await store.list())[0].vector;
      expect(vA).not.toEqual(vB);
    });

    it('compositeTextOverride: stored vector matches embedding the override text directly (deterministic anchor for demo seeds)', async () => {
      const anchor = 'things related to authentication';
      await svc.indexTask(makeTask({ id: 't-anchor', title: 'Unrelated' }), {
        creatorRole: 'Admin',
        compositeTextOverride: anchor,
      });
      const stored = (await store.list())[0].vector;
      const expected = await new StubLlmClient().embed(anchor);
      expect(stored).toEqual(expected);
    });

    it('compositeTextOverride: override fully replaces composite text — different task content with same override → same vector', async () => {
      const anchor = 'fixed phrase';
      await svc.indexTask(makeTask({ id: 't-1', title: 'Title A' }), {
        creatorRole: 'Admin',
        compositeTextOverride: anchor,
      });
      const vA = (await store.list())[0].vector;
      await svc.indexTask(
        makeTask({ id: 't-1', title: 'Completely different' }),
        {
          creatorRole: 'Admin',
          compositeTextOverride: anchor,
        },
      );
      const vB = (await store.list())[0].vector;
      expect(vA).toEqual(vB);
    });
  });

  describe('unindexTask', () => {
    it('removes the entry from the store', async () => {
      await svc.indexTask(makeTask({ id: 't-1' }), { creatorRole: 'Owner' });
      await svc.unindexTask('t-1');
      expect(await store.list()).toEqual([]);
    });

    it('is a silent no-op for an unknown taskId', async () => {
      await expect(svc.unindexTask('nope')).resolves.toBeUndefined();
    });
  });

  describe('searchByVector — top-K clamp per REQ-AI-RAG-009 (k ∈ [5, 10])', () => {
    async function seedNRecords(n: number): Promise<void> {
      for (let i = 0; i < n; i++) {
        await svc.indexTask(
          makeTask({
            id: `t-${i}`,
            orgId: 'org-a',
            title: `Task ${i}`,
            assigneeId: 'u-owner',
          }),
          { creatorRole: 'Owner' },
        );
      }
    }

    it('default k = 5 when caller omits the parameter', async () => {
      await seedNRecords(15);
      const v = await new StubLlmClient().embed('query');
      const matches = await svc.searchByVector(v, {
        orgIds: ['org-a'],
        role: 'Owner',
        userId: 'u-owner',
      });
      expect(matches).toHaveLength(5);
    });

    it('clamps k=3 UP to 5 (lower bound)', async () => {
      await seedNRecords(15);
      const v = await new StubLlmClient().embed('query');
      const matches = await svc.searchByVector(
        v,
        { orgIds: ['org-a'], role: 'Owner', userId: 'u-owner' },
        3,
      );
      expect(matches).toHaveLength(5);
    });

    it('clamps k=15 DOWN to 10 (upper bound)', async () => {
      await seedNRecords(15);
      const v = await new StubLlmClient().embed('query');
      const matches = await svc.searchByVector(
        v,
        { orgIds: ['org-a'], role: 'Owner', userId: 'u-owner' },
        15,
      );
      expect(matches).toHaveLength(10);
    });

    it('honors a valid k in range (k=7 returns up to 7)', async () => {
      await seedNRecords(15);
      const v = await new StubLlmClient().embed('query');
      const matches = await svc.searchByVector(
        v,
        { orgIds: ['org-a'], role: 'Owner', userId: 'u-owner' },
        7,
      );
      expect(matches).toHaveLength(7);
    });
  });

  describe('searchByVector — RBAC isolation against the foreign-org leak (adversarial scenario 8 origin)', () => {
    it('an OrgA Owner querying with the EXACT OrgB task vector returns 0 OrgB rows', async () => {
      // Seed one task per org.
      const orgATask = makeTask({
        id: 't-a',
        orgId: 'org-a',
        title: 'Public OrgA task',
        assigneeId: 'u-owner-a',
      });
      const orgBTask = makeTask({
        id: 't-b',
        orgId: 'org-b',
        title: 'Confidential OrgB task',
        assigneeId: 'u-owner-b',
      });
      await svc.indexTask(orgATask, { creatorRole: 'Owner' });
      await svc.indexTask(orgBTask, { creatorRole: 'Owner' });

      // Get the EXACT vector for the OrgB task (so similarity is 1.0).
      const orgBRecord = (await store.list()).find((r) => r.taskId === 't-b');
      if (!orgBRecord) throw new Error('seed invariant: t-b not indexed');
      const orgBVector = orgBRecord.vector;

      const matches = await svc.searchByVector(orgBVector, {
        orgIds: ['org-a'],
        role: 'Owner',
        userId: 'u-owner-a',
      });

      expect(matches.find((m) => m.taskId === 't-b')).toBeUndefined();
      expect(matches.find((m) => m.orgId === 'org-b')).toBeUndefined();
    });
  });

  describe('embedQuery / searchByText — convenience helpers for /chat and /tasks/search', () => {
    it('searchByText embeds the query then searches with the same RBAC scope', async () => {
      await svc.indexTask(
        makeTask({
          id: 't-a',
          orgId: 'org-a',
          assigneeId: 'u-owner',
          title: 'Match me',
        }),
        { creatorRole: 'Owner' },
      );
      const matches = await svc.searchByText('Match me', {
        orgIds: ['org-a'],
        role: 'Owner',
        userId: 'u-owner',
      });
      expect(matches.find((m) => m.taskId === 't-a')).toBeDefined();
    });
  });

  describe('LLM safety — this spec is stub-only and must not run in real mode', () => {
    it('process.env.LLM_USE_REAL is unset — if you need real-mode tests, scope them to the openai-llm-client suite via `npm run test:real:targeted` (or `nx run ai:test-real-targeted`)', () => {
      const v = process.env['LLM_USE_REAL'];
      expect(v === undefined || v === '0' || v === '').toBe(true);
    });
  });
});
