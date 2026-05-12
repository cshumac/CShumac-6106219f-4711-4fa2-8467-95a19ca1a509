import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard, RolesGuard } from '@turbo-vets-init/auth';
import { APP_ENV_FILE_PATHS, AppModule } from './app.module';

interface ProviderRecord {
  provide?: unknown;
  useClass?: unknown;
}

describe('AppModule wiring', () => {
  it('registers JwtAuthGuard AND RolesGuard as APP_GUARD providers (declaration ordering matches the JWT-first → Roles-second stack)', () => {
    const providers = (Reflect.getMetadata('providers', AppModule) ??
      []) as ProviderRecord[];

    const guardClasses = providers
      .filter((p) => typeof p === 'object' && p?.provide === APP_GUARD)
      .map((p) => p.useClass);

    expect(guardClasses).toEqual([JwtAuthGuard, RolesGuard]);
  });

  it('loads .env.local before .env so local secrets override default config', async () => {
    const originalCwd = process.cwd();
    const tempDir = mkdtempSync(join(tmpdir(), 'turbovets-env-'));
    const precedenceKey = 'TURBOVETS_ENV_PRECEDENCE_PROBE';
    const envOnlyKey = 'TURBOVETS_ENV_ONLY_PROBE';
    const localOnlyKey = 'TURBOVETS_ENV_LOCAL_ONLY_PROBE';
    let moduleRef: Awaited<
      ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>
    > | null = null;

    delete process.env[precedenceKey];
    delete process.env[envOnlyKey];
    delete process.env[localOnlyKey];

    try {
      writeFileSync(
        join(tempDir, '.env'),
        `${precedenceKey}=from-env\n${envOnlyKey}=from-env-only\n`,
        'utf8',
      );
      writeFileSync(
        join(tempDir, '.env.local'),
        `${precedenceKey}=from-env-local\n${localOnlyKey}=from-local-only\n`,
        'utf8',
      );

      process.chdir(tempDir);
      moduleRef = await Test.createTestingModule({
        imports: [ConfigModule.forRoot({ envFilePath: APP_ENV_FILE_PATHS })],
      }).compile();

      const config = moduleRef.get(ConfigService);
      expect(config.get<string>(precedenceKey)).toBe('from-env-local');
      expect(config.get<string>(envOnlyKey)).toBe('from-env-only');
      expect(config.get<string>(localOnlyKey)).toBe('from-local-only');
    } finally {
      await moduleRef?.close();
      process.chdir(originalCwd);
      delete process.env[precedenceKey];
      delete process.env[envOnlyKey];
      delete process.env[localOnlyKey];
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
