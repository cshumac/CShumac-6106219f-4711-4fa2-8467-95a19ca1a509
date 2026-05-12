import { hashPassword } from '@turbo-vets-init/auth';
import type { Repository } from 'typeorm';
import { Organization } from '../orgs/organization.entity';
import { User } from '../users/user.entity';

export async function seedIfEmpty(
  users: Repository<User>,
  orgs: Repository<Organization>,
): Promise<void> {
  if ((await users.count()) > 0 || (await orgs.count()) > 0) return;

  await orgs.save([
    orgs.create({ id: 'org-a', name: 'OrgA', parentOrgId: null }),
    orgs.create({
      id: 'org-a-child',
      name: 'OrgA-child',
      parentOrgId: 'org-a',
    }),
  ]);

  const pwHash = await hashPassword('pw');
  await users.save([
    users.create({
      email: 'owner@a.org',
      passwordHash: pwHash,
      role: 'Owner',
      orgId: 'org-a',
    }),
    users.create({
      email: 'admin@a-child.org',
      passwordHash: pwHash,
      role: 'Admin',
      orgId: 'org-a-child',
    }),
    users.create({
      email: 'viewer@a-child.org',
      passwordHash: pwHash,
      role: 'Viewer',
      orgId: 'org-a-child',
    }),
  ]);
}
