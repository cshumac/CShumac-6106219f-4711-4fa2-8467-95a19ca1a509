/**
 * Auth + JWT e2e flows — F1 from docs/PRD.md.
 *
 * What we cover:
 *   - bcrypt-backed login succeeds for every seeded role
 *   - wrong password / unknown user returns 401 with no token leak
 *   - protected endpoints reject missing / malformed / wrong-secret tokens
 *   - /auth/me returns the rehydrated AuthenticatedUser for a fresh JWT
 */
import axios from 'axios';
import { SEED, login } from './__fixtures__/helpers';

describe('Auth + JWT', () => {
  it('issues an accessToken for each seeded role', async () => {
    for (const cred of [SEED.ownerA, SEED.adminAChild, SEED.viewerAChild]) {
      const res = await axios.post(
        '/auth/login',
        cred,
        { validateStatus: () => true },
      );
      expect(res.status).toBe(200);
      expect(typeof res.data.accessToken).toBe('string');
      expect(res.data.accessToken.length).toBeGreaterThan(20);
    }
  });

  it('returns 401 for an unknown email (no token leak)', async () => {
    const res = await axios.post(
      '/auth/login',
      { email: 'nope@nope.com', password: 'pw' },
      { validateStatus: () => true },
    );
    expect(res.status).toBe(401);
    expect(res.data.accessToken).toBeUndefined();
  });

  it('returns 401 for the right email with the wrong password', async () => {
    const res = await axios.post(
      '/auth/login',
      { email: SEED.ownerA.email, password: 'definitely-wrong' },
      { validateStatus: () => true },
    );
    expect(res.status).toBe(401);
    expect(res.data.accessToken).toBeUndefined();
  });

  it('rejects /tasks with no Authorization header (401)', async () => {
    const res = await axios.get('/tasks', { validateStatus: () => true });
    expect(res.status).toBe(401);
  });

  it('rejects /tasks with a malformed bearer (401)', async () => {
    const res = await axios.get('/tasks', {
      headers: { Authorization: 'Bearer not-a-jwt' },
      validateStatus: () => true,
    });
    expect(res.status).toBe(401);
  });

  it('rejects /tasks with a different-secret JWT (401)', async () => {
    // Construct a syntactically valid JWT with a clearly-wrong signature
    // — no need to know the real secret; we want to assert that the
    // verifier rejects it rather than silently treating it as anonymous.
    const header = Buffer.from(
      JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
    ).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'forged', orgId: 'org-a', role: 'Owner' }),
    ).toString('base64url');
    const sig = 'forged-signature';
    const res = await axios.get('/tasks', {
      headers: { Authorization: `Bearer ${header}.${payload}.${sig}` },
      validateStatus: () => true,
    });
    expect(res.status).toBe(401);
  });

  it('exposes /auth/me with the rehydrated AuthenticatedUser', async () => {
    const owner = await login(SEED.ownerA.email, SEED.ownerA.password);
    const res = await owner.client.get('/auth/me');
    expect(res.status).toBe(200);
    // Payload shape varies by JwtStrategy implementation; we only
    // assert on the contract carried by AuthenticatedUser: a userId-ish
    // string + the role + the orgId.
    expect(typeof res.data).toBe('object');
    expect(res.data).toEqual(
      expect.objectContaining({
        role: 'Owner',
        orgId: expect.stringMatching(/^org-a/),
      }),
    );
  });
});
