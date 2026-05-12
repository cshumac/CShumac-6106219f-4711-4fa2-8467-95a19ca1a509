import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { AUDIT_LOGGER, type AuditLogger } from '@turbo-vets-init/auth';
import type { Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';
import { AuditController } from './audit.controller';
import { AuditModule } from './audit.module';
import { DbAuditLogger } from './audit.service';

describe('AuditModule', () => {
  it('boots with TypeOrmModule.forFeature([AuditLog]), exposes AUDIT_LOGGER bound to DbAuditLogger, and provides AuditController', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [AuditLog],
          synchronize: true,
        }),
        AuditModule,
      ],
    }).compile();
    await moduleRef.init();

    const logger = moduleRef.get<AuditLogger>(AUDIT_LOGGER);
    expect(logger).toBeInstanceOf(DbAuditLogger);

    const controller = moduleRef.get(AuditController);
    expect(controller).toBeInstanceOf(AuditController);

    const repo = moduleRef.get<Repository<AuditLog>>(
      getRepositoryToken(AuditLog),
    );
    expect(typeof repo.find).toBe('function');

    await moduleRef.close();
  });
});
