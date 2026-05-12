import { InMemoryVectorStore } from './in-memory-vector-store';
import type { EmbeddingRecord } from './embedding-store';

function makeVector(seed: number): number[] {
  return Array.from({ length: 8 }, (_, i) => Math.sin(seed + i));
}

function makeRecord(overrides: Partial<EmbeddingRecord>): EmbeddingRecord {
  return {
    taskId: 't1',
    orgId: 'org-a',
    role: 'Admin',
    assigneeId: null,
    vector: makeVector(1),
    ...overrides,
  };
}

describe('InMemoryVectorStore', () => {
  describe('upsert / delete / list', () => {
    it('upsert(record) inserts a new record keyed by taskId', async () => {
      const store = new InMemoryVectorStore();
      await store.upsert(makeRecord({ taskId: 't1' }));
      const all = await store.list();
      expect(all).toHaveLength(1);
      expect(all[0].taskId).toBe('t1');
    });

    it('upsert(record) on an existing taskId REPLACES, never duplicates', async () => {
      const store = new InMemoryVectorStore();
      await store.upsert(makeRecord({ taskId: 't1', vector: makeVector(1) }));
      await store.upsert(makeRecord({ taskId: 't1', vector: makeVector(99) }));
      const all = await store.list();
      expect(all).toHaveLength(1);
      expect(all[0].vector).toEqual(makeVector(99));
    });

    it('delete(taskId) removes the entry; subsequent list() omits it', async () => {
      const store = new InMemoryVectorStore();
      await store.upsert(makeRecord({ taskId: 't1' }));
      await store.upsert(makeRecord({ taskId: 't2' }));
      await store.delete('t1');
      const all = await store.list();
      expect(all.map((r) => r.taskId)).toEqual(['t2']);
    });

    it('delete on a missing taskId is a silent no-op', async () => {
      const store = new InMemoryVectorStore();
      await expect(store.delete('nope')).resolves.toBeUndefined();
    });
  });

  describe('searchByVector — RBAC filter is applied at the store layer', () => {
    async function seed(): Promise<InMemoryVectorStore> {
      const store = new InMemoryVectorStore();
      await store.upsert(
        makeRecord({
          taskId: 't-a-1',
          orgId: 'org-a',
          assigneeId: 'u-owner',
          vector: makeVector(1),
        }),
      );
      await store.upsert(
        makeRecord({
          taskId: 't-a-child-assigned',
          orgId: 'org-a-child',
          assigneeId: 'u-viewer',
          vector: makeVector(2),
        }),
      );
      await store.upsert(
        makeRecord({
          taskId: 't-a-child-unassigned',
          orgId: 'org-a-child',
          assigneeId: null,
          vector: makeVector(3),
        }),
      );
      await store.upsert(
        makeRecord({
          taskId: 't-b-1',
          orgId: 'org-b',
          assigneeId: 'u-owner-b',
          vector: makeVector(4),
        }),
      );
      return store;
    }

    it('Owner of OrgA (effective orgs = [org-a, org-a-child]) sees OrgA + OrgA-child, never OrgB', async () => {
      const store = await seed();
      const matches = await store.searchByVector(
        makeVector(1),
        { orgIds: ['org-a', 'org-a-child'], role: 'Owner', userId: 'u-owner' },
        10,
      );
      const ids = matches.map((m) => m.taskId);
      expect(ids).toEqual(
        expect.arrayContaining([
          't-a-1',
          't-a-child-assigned',
          't-a-child-unassigned',
        ]),
      );
      expect(ids).not.toContain('t-b-1');
    });

    it('Admin of OrgA-child (effective orgs = [org-a-child]) sees only org-a-child rows; never parent OrgA', async () => {
      const store = await seed();
      const matches = await store.searchByVector(
        makeVector(1),
        { orgIds: ['org-a-child'], role: 'Admin', userId: 'u-admin' },
        10,
      );
      const orgs = matches.map((m) => m.orgId);
      expect(orgs.every((o) => o === 'org-a-child')).toBe(true);
    });

    it('Viewer additionally restricted to assigneeId === userId — never sees teammates\' tasks', async () => {
      const store = await seed();
      const matches = await store.searchByVector(
        makeVector(1),
        { orgIds: ['org-a-child'], role: 'Viewer', userId: 'u-viewer' },
        10,
      );
      const ids = matches.map((m) => m.taskId);
      expect(ids).toEqual(['t-a-child-assigned']);
    });

    it('Viewer with no assigned tasks returns empty list (no leak across users)', async () => {
      const store = await seed();
      const matches = await store.searchByVector(
        makeVector(1),
        {
          orgIds: ['org-a-child'],
          role: 'Viewer',
          userId: 'u-different-viewer',
        },
        10,
      );
      expect(matches).toEqual([]);
    });

    it('foreign-org leak test — Owner of OrgA querying with the OrgB task vector still returns 0 OrgB rows (RBAC trumps similarity)', async () => {
      const store = await seed();
      const orgBVector = makeVector(4);
      const matches = await store.searchByVector(
        orgBVector,
        { orgIds: ['org-a', 'org-a-child'], role: 'Owner', userId: 'u-owner' },
        10,
      );
      expect(matches.find((m) => m.orgId === 'org-b')).toBeUndefined();
    });

    it('orders results by descending cosine similarity', async () => {
      const store = await seed();
      const matches = await store.searchByVector(
        makeVector(1),
        { orgIds: ['org-a', 'org-a-child'], role: 'Owner', userId: 'u-owner' },
        10,
      );
      for (let i = 1; i < matches.length; i++) {
        expect(matches[i].similarity).toBeLessThanOrEqual(
          matches[i - 1].similarity,
        );
      }
    });

    it('honors the k parameter for the slice (caller-supplied; no clamping at the store level)', async () => {
      const store = await seed();
      const matches = await store.searchByVector(
        makeVector(1),
        { orgIds: ['org-a', 'org-a-child'], role: 'Owner', userId: 'u-owner' },
        2,
      );
      expect(matches).toHaveLength(2);
    });
  });
});
