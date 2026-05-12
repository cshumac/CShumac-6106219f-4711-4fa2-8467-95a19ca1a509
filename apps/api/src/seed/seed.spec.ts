import { DataSource } from 'typeorm';
import { Organization } from '../orgs/organization.entity';
import { User } from '../users/user.entity';
import { seedIfEmpty } from './seed';

import { verifyPassword } from '@turbo-vets-init/auth';

describe('seedIfEmpty (Issue 02 fixture: 2-level org hierarchy + Owner/Admin/Viewer)', () => {
  let ds: DataSource;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [User, Organization],
      synchronize: true,
    });
    await ds.initialize();
    await seedIfEmpty(
      ds.getRepository(User),
      ds.getRepository(Organization),
    );
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
  });

  it('creates OrgA as a parent (parentOrgId === null)', async () => {
    const orgA = await ds
      .getRepository(Organization)
      .findOne({ where: { id: 'org-a' } });
    expect(orgA).toBeDefined();
    expect(orgA?.parentOrgId).toBeNull();
  });

  it('creates OrgA-child as a child of OrgA (parentOrgId === "org-a")', async () => {
    const child = await ds
      .getRepository(Organization)
      .findOne({ where: { id: 'org-a-child' } });
    expect(child).toBeDefined();
    expect(child?.parentOrgId).toBe('org-a');
  });

  it('creates ownerA (Owner of OrgA)', async () => {
    const u = await ds
      .getRepository(User)
      .findOne({ where: { email: 'owner@a.org' } });
    expect(u).toBeDefined();
    expect(u?.role).toBe('Owner');
    expect(u?.orgId).toBe('org-a');
  });

  it('creates adminAchild (Admin of OrgA-child)', async () => {
    const u = await ds
      .getRepository(User)
      .findOne({ where: { email: 'admin@a-child.org' } });
    expect(u).toBeDefined();
    expect(u?.role).toBe('Admin');
    expect(u?.orgId).toBe('org-a-child');
  });

  it('creates viewerAchild (Viewer of OrgA-child)', async () => {
    const u = await ds
      .getRepository(User)
      .findOne({ where: { email: 'viewer@a-child.org' } });
    expect(u).toBeDefined();
    expect(u?.role).toBe('Viewer');
    expect(u?.orgId).toBe('org-a-child');
  });

  it('every seeded user has a bcrypt-hashed password (NEVER plaintext) that verifies against "pw"', async () => {
    const users = await ds.getRepository(User).find();
    expect(users.length).toBeGreaterThanOrEqual(3);
    for (const u of users) {
      expect(u.passwordHash).not.toBe('pw');
      expect(u.passwordHash).toMatch(/^\$2[aby]\$/);
      await expect(verifyPassword('pw', u.passwordHash)).resolves.toBe(true);
    }
  });

  it('is idempotent — re-running on a populated DB does not duplicate fixtures', async () => {
    const usersBefore = await ds.getRepository(User).count();
    const orgsBefore = await ds.getRepository(Organization).count();
    await seedIfEmpty(
      ds.getRepository(User),
      ds.getRepository(Organization),
    );
    expect(await ds.getRepository(User).count()).toBe(usersBefore);
    expect(await ds.getRepository(Organization).count()).toBe(orgsBefore);
  });
});
