import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LlmAuditInterceptor } from '@turbo-vets-init/ai';
import { AUDIT_LOGGER } from '@turbo-vets-init/auth';
import { AuditLog } from '../audit/audit-log.entity';
import { LLM_AUDIT_INTERCEPTOR, LlmModule } from './llm.module';
import { LlmInteraction } from './llm-interaction.entity';

async function compileModule(): Promise<{
  interceptor: LlmAuditInterceptor;
  config: ConfigService;
}> {
  const auditStub = { log: jest.fn() };
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      LlmModule,
    ],
  })
    // The TypeORM repos for both this module's LlmInteraction entity AND
    // for AuditModule's AuditLog entity must be stubbed because the test
    // does not boot a DataSource.
    .overrideProvider(getRepositoryToken(LlmInteraction))
    .useValue({})
    .overrideProvider(getRepositoryToken(AuditLog))
    .useValue({})
    .overrideProvider(AUDIT_LOGGER)
    .useValue(auditStub)
    .compile();

  return {
    interceptor: moduleRef.get(LLM_AUDIT_INTERCEPTOR),
    config: moduleRef.get(ConfigService),
  };
}

describe('LlmModule', () => {
  afterEach(() => {
    delete process.env.CANARY_TOKEN;
    delete process.env.LLM_USE_REAL;
  });

  it('provides LLM_AUDIT_INTERCEPTOR as an LlmAuditInterceptor instance', async () => {
    const { interceptor } = await compileModule();
    expect(interceptor).toBeInstanceOf(LlmAuditInterceptor);
  });

  it('reads CANARY_TOKEN from ConfigService when present', async () => {
    process.env.CANARY_TOKEN = '__CUSTOM_CANARY__';
    const { interceptor, config } = await compileModule();
    expect(config.get<string>('CANARY_TOKEN')).toBe('__CUSTOM_CANARY__');
    // The interceptor instance was constructed without throwing — the
    // construction-time guard rejects empty/whitespace tokens, so a
    // wrong env value would have surfaced here.
    expect(interceptor).toBeInstanceOf(LlmAuditInterceptor);
  });

  it('exports LLM_AUDIT_INTERCEPTOR for downstream modules', () => {
    const exportsMeta = Reflect.getMetadata('exports', LlmModule) as unknown[];
    expect(Array.isArray(exportsMeta)).toBe(true);
    expect(exportsMeta).toContain(LLM_AUDIT_INTERCEPTOR);
  });

  // ─────────────────────────────────────────────────────────────────────
  // REC2-10 codex high #6 closure: when LLM_USE_REAL=1, the deployment
  // MUST set its own high-entropy CANARY_TOKEN. Falling back to the
  // shipped DEFAULT_CANARY_TOKEN gives an attacker a known marker to
  // explicitly avoid emitting, defeating the detector.
  // ─────────────────────────────────────────────────────────────────────

  describe('REC2-10 closure: CANARY_TOKEN required in production', () => {
    it('throws when LLM_USE_REAL=1 and CANARY_TOKEN is unset (defaults to DEFAULT_CANARY_TOKEN)', async () => {
      process.env.LLM_USE_REAL = '1';
      delete process.env.CANARY_TOKEN;
      await expect(compileModule()).rejects.toThrow(/CANARY_TOKEN/i);
    });

    it('throws when LLM_USE_REAL=1 and CANARY_TOKEN equals the shipped default', async () => {
      process.env.LLM_USE_REAL = '1';
      process.env.CANARY_TOKEN = '__SYSTEM_BOUNDARY_42__';
      await expect(compileModule()).rejects.toThrow(/CANARY_TOKEN/i);
    });

    it('accepts a deployment-specific CANARY_TOKEN under LLM_USE_REAL=1', async () => {
      process.env.LLM_USE_REAL = '1';
      process.env.CANARY_TOKEN = '__deployment_specific_high_entropy_42__';
      const { interceptor } = await compileModule();
      expect(interceptor).toBeInstanceOf(LlmAuditInterceptor);
    });

    it('still allows the default token under LLM_USE_REAL=0 / unset (test/dev/stub paths)', async () => {
      delete process.env.LLM_USE_REAL;
      delete process.env.CANARY_TOKEN;
      const { interceptor } = await compileModule();
      expect(interceptor).toBeInstanceOf(LlmAuditInterceptor);
    });
  });
});
