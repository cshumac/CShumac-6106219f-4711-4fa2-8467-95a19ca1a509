import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { OrgLookupService } from './org-lookup.service';
import { Organization } from './organization.entity';
import { OrgsModule } from './orgs.module';

describe('OrgsModule', () => {
  it('boots with TypeOrmModule.forFeature([Organization]) and provides OrgLookupService + Organization repo', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [Organization],
          synchronize: true,
        }),
        OrgsModule,
      ],
    }).compile();
    await moduleRef.init();

    expect(moduleRef.get(OrgLookupService)).toBeInstanceOf(OrgLookupService);
    const repo = moduleRef.get<Repository<Organization>>(
      getRepositoryToken(Organization),
    );
    expect(typeof repo.find).toBe('function');

    await moduleRef.close();
  });
});
