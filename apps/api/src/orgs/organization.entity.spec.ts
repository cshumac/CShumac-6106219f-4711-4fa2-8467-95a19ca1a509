import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Organization } from './organization.entity';

describe('Organization entity (TypeORM)', () => {
  let ds: DataSource;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [Organization],
      synchronize: true,
    });
    await ds.initialize();
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
  });

  it('persists a parent organization (parentOrgId === null)', async () => {
    const repo = ds.getRepository(Organization);
    const saved = await repo.save({
      id: 'org-a',
      name: 'OrgA',
      parentOrgId: null,
    });
    expect(saved.id).toBe('org-a');
    expect(saved.name).toBe('OrgA');
    expect(saved.parentOrgId).toBeNull();
  });

  it('persists a child organization pointing at its parent via parentOrgId', async () => {
    const repo = ds.getRepository(Organization);
    await repo.save({ id: 'org-b', name: 'OrgB', parentOrgId: null });
    const child = await repo.save({
      id: 'org-b-child',
      name: 'OrgB-child',
      parentOrgId: 'org-b',
    });
    expect(child.parentOrgId).toBe('org-b');
  });

  it('exposes a findChildOrgIds-friendly query: select parentOrgId === parent', async () => {
    const repo = ds.getRepository(Organization);
    await repo.save({ id: 'org-c', name: 'OrgC', parentOrgId: null });
    await repo.save({
      id: 'org-c-child',
      name: 'OrgC-child',
      parentOrgId: 'org-c',
    });
    const children = await repo.find({ where: { parentOrgId: 'org-c' } });
    expect(children.map((o) => o.id)).toEqual(['org-c-child']);
  });
});
