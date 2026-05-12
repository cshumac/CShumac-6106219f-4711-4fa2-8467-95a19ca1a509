import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrgLookup } from '@turbo-vets-init/auth';
import { Repository } from 'typeorm';
import { Organization } from './organization.entity';

@Injectable()
export class OrgLookupService implements OrgLookup {
  constructor(
    @InjectRepository(Organization)
    private readonly orgs: Repository<Organization>,
  ) {}

  async findChildOrgIds(parentOrgId: string): Promise<string[]> {
    const rows = await this.orgs.find({
      where: { parentOrgId },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
