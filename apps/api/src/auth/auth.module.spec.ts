import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AUDIT_LOGGER, type AuditLogger } from '@turbo-vets-init/auth';
import { AuditLog } from '../audit/audit-log.entity';
import { DbAuditLogger } from '../audit/audit.service';
import { Organization } from '../orgs/organization.entity';
import { User } from '../users/user.entity';
import { AuthModule } from './auth.module';

/**
 * Issue 04 swap: AuthModule no longer provides NoopAuditLogger directly.
 * It pulls the AUDIT_LOGGER binding from AuditModule (which binds the
 * DB-backed `DbAuditLogger`) and re-exports it for downstream consumers
 * (TasksModule, etc.). This spec pins the new wiring so the swap can't
 * silently regress to a noop in a future refactor.
 */
describe('AuthModule audit wiring (issue 04)', () => {
  it('exposes AUDIT_LOGGER bound to the DB-backed DbAuditLogger (no NoopAuditLogger)', async () => {
    process.env.JWT_SECRET = 'auth-module-spec-secret';
    process.env.JWT_EXPIRES_IN = '24h';

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [User, Organization, AuditLog],
          synchronize: true,
        }),
        AuthModule,
      ],
    }).compile();
    await moduleRef.init();

    const logger = moduleRef.get<AuditLogger>(AUDIT_LOGGER);
    expect(logger).toBeInstanceOf(DbAuditLogger);

    await moduleRef.close();
  });
});
