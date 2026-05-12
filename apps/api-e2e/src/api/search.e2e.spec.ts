/**
 * Task search e2e — F9 (semantic search) + the keyword-vs-semantic
 * contrast that's central to the demo.
 *
 * The deterministic demo seed (issue 05a) anchors the auth-cluster task
 * `task-auth-001` onto the literal phrase "things related to
 * authentication" so semantic@top-K=5 surfaces an authentication-themed
 * task while the same query in keyword mode does not (no literal
 * "authentication" appears in any seeded title or description).
 */
import { loginAll, type LoggedInWorld } from './__fixtures__/helpers';

const ANCHOR_QUERY = 'things related to authentication';

describe('Task search (keyword vs semantic)', () => {
  let world: LoggedInWorld;

  beforeAll(async () => {
    world = await loginAll();
  });

  it('GET /tasks/search?q=&mode=keyword returns nothing for the anchor query', async () => {
    const res = await world.owner.client.get('/tasks/search', {
      params: { q: ANCHOR_QUERY, mode: 'keyword' },
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    // The seed deliberately avoids the literal word "authentication" in
    // any task title or description, so the keyword path returns []
    // for this exact phrase.
    expect(res.data).toEqual([]);
  });

  it('GET /tasks/search?q=&mode=semantic surfaces an auth-themed task', async () => {
    const res = await world.owner.client.get('/tasks/search', {
      params: { q: ANCHOR_QUERY, mode: 'semantic' },
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    expect(res.data.length).toBeGreaterThan(0);

    // Each row carries the documented score field; the top hit is the
    // anchored task-auth-001 (cosine 1.0 by design).
    for (const row of res.data) {
      expect(typeof row.score).toBe('number');
      expect(row.score).toBeGreaterThan(0);
      expect(row.score).toBeLessThanOrEqual(1.0001);
    }
    const top = res.data[0];
    // The seed pins the anchor — the top result is task-auth-001 with
    // similarity 1.0 (allow tiny float drift).
    expect(top.id).toBe('task-auth-001');
    expect(top.score).toBeGreaterThan(0.99);
  });

  it('returns 400 q_required when q is empty', async () => {
    const res = await world.owner.client.get('/tasks/search', {
      params: { q: '', mode: 'keyword' },
    });
    expect(res.status).toBe(400);
    expect(res.data.error).toBe('q_required');
  });

  it('returns 400 invalid_mode for an unknown mode', async () => {
    const res = await world.owner.client.get('/tasks/search', {
      params: { q: 'oauth', mode: 'fuzzy' },
    });
    expect(res.status).toBe(400);
    expect(res.data.error).toBe('invalid_mode');
    expect(res.data.allowed).toEqual(
      expect.arrayContaining(['keyword', 'semantic']),
    );
  });

  it('Viewer scope is enforced even on semantic mode', async () => {
    const res = await world.viewer.client.get('/tasks/search', {
      params: { q: ANCHOR_QUERY, mode: 'semantic' },
    });
    expect(res.status).toBe(200);
    // Viewer can search semantically, but the RBAC pre-filter at the
    // vector store ensures only own-assigned hits surface. The query
    // either yields rows assigned to viewer or yields none — never a
    // foreign-org row.
    const meRes = await world.viewer.client.get('/auth/me');
    const viewerId =
      meRes.data.userId ?? meRes.data.sub ?? meRes.data.id;
    for (const row of res.data) {
      expect(row.assigneeId).toBe(viewerId);
    }
  });
});
