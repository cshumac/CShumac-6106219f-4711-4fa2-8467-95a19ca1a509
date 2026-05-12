import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import {
  CategorizationService,
  LLM_CLIENT,
  type LlmClient,
} from '@turbo-vets-init/ai';
import { AuditModule } from '../audit/audit.module';
import { ChatThrottlerGuard } from '../chat/chat-throttler.guard';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { LlmModule } from '../llm/llm.module';
import { CategorizeController } from './categorize.controller';
import { CategorizeService } from './categorize.service';

const DEFAULT_CHAT_RPM = 20;

/**
 * Wires the `POST /categorize` endpoint (issue 11 — D).
 *
 * The libs/ai `CategorizationService` is constructed via factory so it
 * receives the same `LLM_CLIENT` binding used by the chat / embeddings
 * pipeline (StubLlmClient by default; OpenAiLlmClient only when
 * `LLM_USE_REAL=1`). Reusing `EmbeddingsModule` solely to pull
 * `LlmClientModule.forRoot()` into the dependency graph — the embedding
 * index itself is unused here, but the global `LLM_CLIENT` provider
 * tunnels through cleanly that way without re-registering the dynamic
 * module.
 *
 * The `ChatThrottlerGuard` reuses the same `MAX_CHAT_REQUESTS_PER_MINUTE`
 * envelope used by `/chat/ask` so a single user's combined
 * /chat + /categorize spend stays bounded at one rate-limit window
 * (issue 10 — H).
 */
@Module({
  imports: [
    ConfigModule,
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          {
            name: 'categorize',
            ttl: 60_000,
            limit: parseRpm(
              config.get<string>('MAX_CHAT_REQUESTS_PER_MINUTE'),
            ),
          },
        ],
      }),
    }),
    EmbeddingsModule, // transitively provides LLM_CLIENT (LlmClientModule.forRoot is global)
    AuditModule, // exports AUDIT_LOGGER
    LlmModule, // exports LLM_AUDIT_INTERCEPTOR (issue 10)
  ],
  controllers: [CategorizeController],
  providers: [
    {
      provide: CategorizationService,
      inject: [LLM_CLIENT],
      useFactory: (llm: LlmClient) => new CategorizationService(llm),
    },
    CategorizeService,
    ChatThrottlerGuard,
  ],
  exports: [CategorizeService],
})
export class CategorizeModule {}

/**
 * See `chat.module.ts` `parseRpm` — same contract, copied verbatim. A
 * shared helper would tug both modules into a tiny "rate-limit utils"
 * lib that's not load-bearing enough to justify yet.
 */
function parseRpm(raw: string | undefined): number {
  if (raw === undefined || raw === '' || !/^-?\d+$/.test(raw)) {
    return DEFAULT_CHAT_RPM;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
    return DEFAULT_CHAT_RPM;
  }
  if (n > 1000) return 1000;
  return n;
}
