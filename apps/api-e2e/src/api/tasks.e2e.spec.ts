/**
 * Tasks CRUD + RBAC + audit linkage — F2..F4 from docs/PRD.md.
 *
 * Each role gets its own scope assertion, then we exercise the
 * write-side as Owner (the only role that may delete in this app),
 * confirming that the audit log carries a row for every mutation.
 *
 * Cleanup runs in afterAll so a failure mid-test doesn't leak a task
 * into the seeded corpus.
 */
import { loginAll, deleteTaskQuiet, type LoggedInWorld } from './__fixtures__/helpers';

describe('Tasks CRUD + RBAC', () => {
  let world: LoggedInWorld;
  const created: string[] = [];

  beforeAll(async () => {
    world = await loginAll();
  });

  afterAll(async () => {
    for (const id of created) await deleteTaskQuiet(world.owner.client, id);
  });

  it('Owner can list tasks across own org + child orgs', async () => {
    const res = await world.owner.client.get('/tasks');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    // The deterministic demo seed (issue 05a) plants ~30+ tasks across
    // org-a / org-a-child. Owner sees both.
    const orgIds = new Set(res.data.map((t: { orgId: string }) => t.orgId));
    expect(orgIds.size).toBeGreaterThanOrEqual(1);
    for (const orgId of orgIds) {
      expect(['org-a', 'org-a-child']).toContain(orgId);
    }
  });

  it('Admin sees own org only (no foreign orgs)', async () => {
    const res = await world.admin.client.get('/tasks');
    expect(res.status).toBe(200);
    for (const task of res.data) {
      expect(task.orgId).toBe('org-a-child');
    }
  });

  it('Viewer sees only own assigned tasks (Viewer scope)', async () => {
    const meRes = await world.viewer.client.get('/auth/me');
    expect(meRes.status).toBe(200);
    const viewerId = meRes.data.userId ?? meRes.data.sub ?? meRes.data.id;
    expect(typeof viewerId).toBe('string');

    const res = await world.viewer.client.get('/tasks');
    expect(res.status).toBe(200);
    for (const task of res.data) {
      // Viewer scope: each row's assigneeId must be the Viewer's userId.
      expect(task.assigneeId).toBe(viewerId);
    }
  });

  it('Owner can create a task (201) and the row is indexed', async () => {
    const res = await world.owner.client.post('/tasks', {
      title: 'E2E pristine task',
      description: 'Created by api-e2e to validate POST /tasks happy path.',
      priority: 'medium',
      tags: ['e2e', 'pristine'],
    });
    expect(res.status).toBe(201);
    expect(res.data.id).toMatch(/.+/);
    expect(res.data.title).toBe('E2E pristine task');
    created.push(res.data.id);

    // The new task must be visible to the same Owner immediately.
    const list = await world.owner.client.get('/tasks');
    expect(list.status).toBe(200);
    const found = list.data.find((t: { id: string }) => t.id === res.data.id);
    expect(found).toBeDefined();
  });

  it('Viewer cannot create a task (403)', async () => {
    const res = await world.viewer.client.post('/tasks', {
      title: 'Viewer attempt',
      description: 'should be 403',
      priority: 'low',
    });
    expect(res.status).toBe(403);
  });

  it('Owner can update a task (200) and re-index', async () => {
    expect(created.length).toBeGreaterThan(0);
    const id = created[0];
    const res = await world.owner.client.put(`/tasks/${id}`, {
      status: 'in_progress',
    });
    expect(res.status).toBe(200);
    expect(res.data.status).toBe('in_progress');
  });

  it('Owner can delete a task (204) and audit log records the chain', async () => {
    expect(created.length).toBeGreaterThan(0);
    const id = created.shift() as string;
    const res = await world.owner.client.delete(`/tasks/${id}`);
    expect(res.status).toBe(204);

    // The full audit chain (created/updated/deleted) for this task ID
    // must show up for Owner. The query supports filtering by resource
    // id, but to keep the e2e portable we just scan the most recent
    // page for hits on this id.
    const log = await world.owner.client.get('/audit-log?limit=200');
    expect(log.status).toBe(200);
    const rows = (log.data?.rows ?? log.data) as Array<{
      action: string;
      resourceId?: string;
    }>;
    const actionsForTask = rows
      .filter((r) => r.resourceId === id)
      .map((r) => r.action);
    expect(actionsForTask).toEqual(
      expect.arrayContaining(['task_created', 'task_updated', 'task_deleted']),
    );
  });
});
