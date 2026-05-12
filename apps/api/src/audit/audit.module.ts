import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AUDIT_LOGGER } from '@turbo-vets-init/auth';
import { AuditLog } from './audit-log.entity';
import { AuditController } from './audit.controller';
import { DbAuditLogger } from './audit.service';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  controllers: [AuditController],
  providers: [
    DbAuditLogger,
    { provide: AUDIT_LOGGER, useExisting: DbAuditLogger },
  ],
  exports: [AUDIT_LOGGER, DbAuditLogger],
})
export class AuditModule {}
