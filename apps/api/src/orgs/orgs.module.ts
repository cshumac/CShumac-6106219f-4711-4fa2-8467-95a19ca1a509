import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrgLookupService } from './org-lookup.service';
import { Organization } from './organization.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Organization])],
  providers: [OrgLookupService],
  exports: [OrgLookupService, TypeOrmModule],
})
export class OrgsModule {}
