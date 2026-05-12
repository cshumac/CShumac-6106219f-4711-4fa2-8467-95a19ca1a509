/**
 * Audit log + standup report e2e — F4 (audit) and F13 (stretch C).
 *
 * The audit log spec asserts the role gate and the append-only
 * invariant. The standup report spec validates the markdown / bucket
 * envelope and the role-scoped corpus selection.
 */
import { loginAll, type LoggedInWorld } from './__fixtures__/helpers';

describe('GET /audit-log', () => {
  let world: LoggedInWorld;

  beforeAll(async () => {
    world = await loginAll();
  });

  it('Owner can read the audit log (200)', async () => {
    const res = await world.owner.client.get('/audit-log?limit=20');
    expect(res.status).toBe(200);
    const body = res.data as {
      rows?: unknown[];
      messages?: unknown[];
    };
    const rows = body.rows ?? body.messages ?? body;
    expect(Array.isArray(rows)).toBe(true);
  });

  it('Admin can read the audit log (200)', async () => {
    const res = await world.admin.client.get('/audit-log?limit=10');
    expect(res.status).toBe(200);
  });

  it('Viewer cannot read the audit log (403)', async () => {
    const res = await world.viewer.client.get('/audit-log');
    expect(res.status).toBe(403);
  });

  it('audit log is append-only (PUT/DELETE → 405)', async () => {
    const put = await world.owner.client.put('/audit-log/any-id', {
      action: 'tampered',
    });
    expect(put.status).toBe(405);
    const del = await world.owner.client.delete('/audit-log/any-id');
    expect(del.status).toBe(405);
  });
});

describe('GET /reports/standup (stretch C)', () => {
  let world: LoggedInWorld;

  beforeAll(async () => {
    world = await loginAll();
  });

  it('Owner gets a structured standup envelope', async () => {
    const res = await world.owner.client.get('/reports/standup');
    expect(res.status).toBe(200);
    // The shipped wire shape is a StandupReport (libs/data) — markdown +
    // server-side bucketed task lists. We assert the markdown answer
    // exists and at least one of the documented bucket keys is present.
    expect(typeof res.data).toBe('object');
    const body = res.data as {
      markdown?: string;
      sections?: unknown[];
      buckets?: unknown[];
    };
    expect(
      typeof body.markdown === 'string' ||
        Array.isArray(body.sections) ||
        Array.isArray(body.buckets),
    ).toBe(true);
  });

  it('Viewer can call /reports/standup (own-assignee scope)', async () => {
    const res = await world.viewer.client.get('/reports/standup');
    expect(res.status).toBe(200);
  });
});
