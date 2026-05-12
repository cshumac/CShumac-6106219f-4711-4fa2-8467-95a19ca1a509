import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { LlmClient } from './llm-client';
import { LLM_CLIENT } from './llm-client.tokens';
import { OpenAiLlmClient } from './openai-llm-client';
import { StubLlmClient } from './stub-llm-client';

/**
 * Resolves the `LLM_CLIENT` provider based on `LLM_USE_REAL`.
 *
 * Defaults to `StubLlmClient` (fail-closed) — the real OpenAI client is
 * only constructed when `LLM_USE_REAL=1` AND an API key is available. This
 * mirrors the CLAUDE.md "LLM safety" invariant: tests, dev server, and
 * benchmarks never make real API calls unless explicitly opted in for
 * that run.
 */
@Module({})
export class LlmClientModule {
  static forRoot(): DynamicModule {
    return {
      module: LlmClientModule,
      imports: [ConfigModule],
      providers: [
        {
          provide: LLM_CLIENT,
          useFactory: (config: ConfigService): LlmClient =>
            buildLlmClient(config),
          inject: [ConfigService],
        },
      ],
      exports: [LLM_CLIENT],
      global: true,
    };
  }
}

function buildLlmClient(config: ConfigService): LlmClient {
  const useReal = config.get<string>('LLM_USE_REAL') === '1';
  if (!useReal) {
    return new StubLlmClient({
      canaryToken: config.get<string>('CANARY_TOKEN') ?? undefined,
      streamDelayMs: resolveStubStreamDelayMs(
        config.get<string>('LLM_STUB_STREAM_DELAY_MS'),
      ),
    });
  }

  const apiKey =
    config.get<string>('LLM_API_KEY') ??
    config.get<string>('OPENAI_API_KEY') ??
    '';
  if (!apiKey) {
    // Fail-closed: even when the operator asked for the real client, missing
    // credentials drop us back to the stub rather than crashing the boot.
    return new StubLlmClient({
      canaryToken: config.get<string>('CANARY_TOKEN') ?? undefined,
      streamDelayMs: resolveStubStreamDelayMs(
        config.get<string>('LLM_STUB_STREAM_DELAY_MS'),
      ),
    });
  }

  return new OpenAiLlmClient({
    apiKey,
    chatModel: config.get<string>('LLM_MODEL') ?? 'gpt-4.1-mini',
    embeddingModel:
      config.get<string>('EMBEDDING_MODEL') ?? 'text-embedding-3-small',
  });
}

function resolveStubStreamDelayMs(raw: string | undefined): number {
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return Math.trunc(n);
  }
  return process.env['NODE_ENV'] === 'test' || process.env['JEST_WORKER_ID']
    ? 0
    : 70;
}
