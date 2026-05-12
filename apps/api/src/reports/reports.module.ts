import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  LLM_CLIENT,
  type LlmClient,
  StandupService,
} from '@turbo-vets-init/ai';
import { AuditModule } from '../audit/audit.module';
import { ChatThrottlerGuard } from '../chat/chat-throttler.guard';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { LlmModule } from '../llm/llm.module';
import { OrgsModule } from '../orgs/orgs.module';
import { Task } from '../tasks/task.entity';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

const DEFAULT_CHAT_RPM = 20;

/**
 * Wires the `GET /reports/standup` endpoint (issue 13 — stretch C).
 *
 * Mirrors the dependency-graph shape of `CategorizeModule` from issue 11:
 *
 *   - `EmbeddingsModule` is imported solely to pull `LlmClientModule.forRoot()`
 *     into the dependency graph. The embedding index itself is unused
 *     here (standup doesn't retrieve via vectors), but the global
 *     `LLM_CLIENT` provider tunnels through cleanly that way without re-
 *     registering the dynamic module.
 *   - `LlmModule` exports `LLM_AUDIT_INTERCEPTOR` for canary detection
 *     and LlmInteraction row persistence, exactly like /chat and
 *     /categorize.
 *   - `OrgsModule` exports `OrgLookupService` so `getEffectiveOrgIds`
 *     can resolve child orgs for the Owner scope path.
 *   - `ChatThrottlerGuard` reuses the same `MAX_CHAT_REQUESTS_PER_MINUTE`
 *     envelope used by /chat/ask + /categorize so a single user's
 *     combined LLM spend per minute stays bounded.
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
            name: 'standup',
            ttl: 60_000,
            limit: parseRpm(
              config.get<string>('MAX_CHAT_REQUESTS_PER_MINUTE'),
            ),
          },
        ],
      }),
    }),
    TypeOrmModule.forFeature([Task]),
    EmbeddingsModule, // transitively provides LLM_CLIENT
    AuditModule, // exports AUDIT_LOGGER
    LlmModule, // exports LLM_AUDIT_INTERCEPTOR (issue 10)
    OrgsModule, // exports OrgLookupService
  ],
  controllers: [ReportsController],
  providers: [
    {
      provide: StandupService,
      inject: [LLM_CLIENT],
      useFactory: (llm: LlmClient) => new StandupService(llm),
    },
    ReportsService,
    ChatThrottlerGuard,
  ],
  exports: [ReportsService],
})
export class ReportsModule {}

/**
 * See `categorize.module.ts` `parseRpm` — same contract, copied verbatim.
 * A shared helper would tug both modules into a tiny "rate-limit utils"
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
