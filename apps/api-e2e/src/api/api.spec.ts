/**
 * Pristine-validation smoke for the live API. Every focused spec sits in
 * its own *.e2e.spec.ts file; this one stays as the "is the server even
 * up and seeded" gate so a setup failure surfaces with a single readable
 * message instead of cascading across nine feature suites.
 */
import axios from 'axios';

describe('API smoke', () => {
  it('responds on / (well-known liveness)', async () => {
    // Any non-5xx is enough to prove the dev server is alive on the
    // expected port. The global JwtAuthGuard fronts every route except
    // POST /auth/login, so an unauthenticated GET / returns 401, not
    // 200 — that's still a live server, not a network error.
    const res = await axios.get('/', { validateStatus: () => true });
    expect(res.status).toBeLessThan(500);
  });

  it('rejects /tasks without a token (401)', async () => {
    const res = await axios.get('/tasks', { validateStatus: () => true });
    expect(res.status).toBe(401);
  });

  it('rejects /audit-log without a token (401)', async () => {
    const res = await axios.get('/audit-log', {
      validateStatus: () => true,
    });
    expect(res.status).toBe(401);
  });

  it('serves the seed accounts (owner@a.org logs in)', async () => {
    const res = await axios.post(
      '/auth/login',
      { email: 'owner@a.org', password: 'pw' },
      { validateStatus: () => true },
    );
    expect(res.status).toBe(200);
    expect(typeof res.data.accessToken).toBe('string');
    expect(res.data.accessToken.length).toBeGreaterThan(20);
  });
});
