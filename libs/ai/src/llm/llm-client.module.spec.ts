import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { LlmClient } from './llm-client';
import { LlmClientModule } from './llm-client.module';
import { LLM_CLIENT } from './llm-client.tokens';
import { OpenAiLlmClient } from './openai-llm-client';
import { StubLlmClient } from './stub-llm-client';

/**
 * The LlmClientModule MUST default to StubLlmClient. Real OpenAI calls are
 * only allowed when LLM_USE_REAL=1 is set explicitly. This guard is a
 * non-negotiable invariant from CLAUDE.md "LLM safety".
 *
 * Tests inject a fake ConfigService directly so process.env (which often
 * has OPENAI_API_KEY set on the developer's machine) cannot leak into the
 * factory and silently swap in a real client.
 */
describe('LlmClientModule (binds LLM_CLIENT based on LLM_USE_REAL)', () => {
  function fakeConfig(env: Record<string, string | undefined>): ConfigService {
    return {
      get: <T>(key: string): T | undefined => env[key] as T | undefined,
    } as unknown as ConfigService;
  }

  async function resolveBinding(
    env: Record<string, string | undefined>,
  ): Promise<LlmClient> {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmClientModule.forRoot()],
    })
      .overrideProvider(ConfigService)
      .useValue(fakeConfig(env))
      .compile();
    return moduleRef.get<LlmClient>(LLM_CLIENT);
  }

  it('binds LLM_CLIENT to StubLlmClient when LLM_USE_REAL is unset (fail-closed default)', async () => {
    const client = await resolveBinding({});
    expect(client).toBeInstanceOf(StubLlmClient);
  });

  it('binds LLM_CLIENT to StubLlmClient when LLM_USE_REAL=0', async () => {
    const client = await resolveBinding({ LLM_USE_REAL: '0' });
    expect(client).toBeInstanceOf(StubLlmClient);
  });

  it('binds LLM_CLIENT to StubLlmClient even when LLM_USE_REAL is "false" or other non-1 strings', async () => {
    const client = await resolveBinding({ LLM_USE_REAL: 'false' });
    expect(client).toBeInstanceOf(StubLlmClient);
  });

  it('binds LLM_CLIENT to OpenAiLlmClient ONLY when LLM_USE_REAL=1 AND an API key is present', async () => {
    const client = await resolveBinding({
      LLM_USE_REAL: '1',
      LLM_API_KEY: 'sk-test',
      LLM_MODEL: 'gpt-4.1-mini',
      EMBEDDING_MODEL: 'text-embedding-3-small',
    });
    expect(client).toBeInstanceOf(OpenAiLlmClient);
  });

  it('falls back to StubLlmClient when LLM_USE_REAL=1 but no API key is present (fail-closed)', async () => {
    const client = await resolveBinding({ LLM_USE_REAL: '1' });
    expect(client).toBeInstanceOf(StubLlmClient);
  });

  it('exports LLM_CLIENT so consumers can inject it', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmClientModule.forRoot()],
      providers: [
        {
          provide: 'consumer',
          useFactory: (c: LlmClient) => c,
          inject: [LLM_CLIENT],
        },
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(fakeConfig({}))
      .compile();
    expect(moduleRef.get('consumer')).toBeInstanceOf(StubLlmClient);
  });
});
