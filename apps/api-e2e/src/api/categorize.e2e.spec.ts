/**
 * Categorize e2e — F11 (Smart Categorization & Auto-Tagging).
 *
 * Stub mode: StubLlmClient pattern-matches title/description keywords
 * (security/auth/cert/ssl, bug/fix, etc.) into deterministic suggestion
 * shapes. We assert the wire envelope, the role gate, and the
 * structural-output contract.
 */
import { loginAll, type LoggedInWorld } from './__fixtures__/helpers';

describe('POST /categorize', () => {
  let world: LoggedInWorld;

  beforeAll(async () => {
    world = await loginAll();
  });

  it('Owner gets {category, priority, tags, estimatedEffort}', async () => {
    const res = await world.owner.client.post('/categorize', {
      title: 'Fix SSL cert renewal',
      description: 'Renewed cert isn’t picking up on staging',
    });
    expect(res.status).toBe(200);
    const body = res.data as {
      category: string;
      priority: string;
      tags: string[];
      estimatedEffort: string | number;
    };
    expect(typeof body.category).toBe('string');
    expect(typeof body.priority).toBe('string');
    expect(Array.isArray(body.tags)).toBe(true);
    expect(['number', 'string']).toContain(typeof body.estimatedEffort);
  });

  it('Admin can call /categorize', async () => {
    const res = await world.admin.client.post('/categorize', {
      title: 'Onboarding access for new contractor',
      description: 'Provision IAM + MFA for Alex',
    });
    expect(res.status).toBe(200);
  });

  it('Viewer cannot call /categorize (403)', async () => {
    const res = await world.viewer.client.post('/categorize', {
      title: 'Should not be allowed',
      description: 'Viewer tried to categorize',
    });
    expect(res.status).toBe(403);
  });

  it('rejects a missing title via the global ValidationPipe (400)', async () => {
    const res = await world.owner.client.post('/categorize', {
      description: 'No title supplied',
    });
    expect(res.status).toBe(400);
  });
});
