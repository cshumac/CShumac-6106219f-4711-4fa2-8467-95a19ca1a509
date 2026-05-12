import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { OrgLookupService } from './org-lookup.service';
import { Organization } from './organization.entity';

describe('OrgLookupService', () => {
  let service: OrgLookupService;
  let repo: Repository<Organization>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [Organization],
          synchronize: true,
        }),
        TypeOrmModule.forFeature([Organization]),
      ],
      providers: [OrgLookupService],
    }).compile();
    await moduleRef.init();

    service = moduleRef.get(OrgLookupService);
    repo = moduleRef.get<Repository<Organization>>(
      getRepositoryToken(Organization),
    );

    await repo.save({ id: 'org-a', name: 'OrgA', parentOrgId: null });
    await repo.save({
      id: 'org-a-child',
      name: 'OrgA-child',
      parentOrgId: 'org-a',
    });
    await repo.save({
      id: 'org-a-child-2',
      name: 'OrgA-child-2',
      parentOrgId: 'org-a',
    });
    await repo.save({ id: 'org-b', name: 'OrgB', parentOrgId: null });
  });

  it('findChildOrgIds returns every child of the given parent in a stable order', async () => {
    const ids = await service.findChildOrgIds('org-a');
    expect([...ids].sort()).toEqual(['org-a-child', 'org-a-child-2']);
  });

  it('findChildOrgIds returns [] for a leaf org with no children', async () => {
    expect(await service.findChildOrgIds('org-a-child')).toEqual([]);
  });

  it('findChildOrgIds returns [] for a parent that does not exist', async () => {
    expect(await service.findChildOrgIds('org-nonexistent')).toEqual([]);
  });
});
