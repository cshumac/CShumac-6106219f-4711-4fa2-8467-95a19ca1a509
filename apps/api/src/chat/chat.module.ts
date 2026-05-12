import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  IntentService,
  LLM_CLIENT,
  type LlmClient,
} from '@turbo-vets-init/ai';
import { AuditModule } from '../audit/audit.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { LlmModule } from '../llm/llm.module';
import { OrgsModule } from '../orgs/orgs.module';
import { Task } from '../tasks/task.entity';
import { TasksModule } from '../tasks/tasks.module';
import { ChatIntentService } from './chat-intent.service';
import { ChatMessageEntity } from './chat-message.entity';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

const DEFAULT_CHAT_RPM = 20;

@Module({
  imports: [
    // ChatMessageEntity is owned by this module; Task repo is needed so
    // ChatService can hydrate retrieved task IDs into `{title, snippet}`
    // citations for the LLM context block.
    TypeOrmModule.forFeature([ChatMessageEntity, Task]),
    // ConfigService is read for RAG_TOP_K (REQ-AI-RAG-009 env tuning).
    // ConfigModule is global in AppModule, but we re-declare it here so
    // standalone module specs can resolve ConfigService without booting
    // the whole AppModule.
    ConfigModule,
    // Issue 10 — rate limiting per user on /chat/ask. The
    // `MAX_CHAT_REQUESTS_PER_MINUTE` env knob defaults to 20 (PLAN.md
    // Phase 7). The per-user resolver lives in chat.controller via
    // `@Throttle()` + a JWT-subject key generator on the global
    // ThrottlerGuard.
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          {
            name: 'chat',
            ttl: 60_000,
            limit: parseRpm(
              config.get<string>('MAX_CHAT_REQUESTS_PER_MINUTE'),
            ),
          },
        ],
      }),
    }),
    // EmbeddingsModule transitively provides LLM_CLIENT (LlmClientModule
    // is registered global via .forRoot() inside EmbeddingsModule).
    EmbeddingsModule,
    OrgsModule, // exports OrgLookupService
    AuditModule, // exports AUDIT_LOGGER for chat_asked rows
    LlmModule, // exports LLM_AUDIT_INTERCEPTOR (issue 10)
    // Issue 14 — TasksModule exports TaskService so ChatIntentService
    // can hand a confirmed draft to the same task-creation path POST
    // /tasks uses (orgId injection, audit row, embedding index update).
    TasksModule,
  ],
  controllers: [ChatController],
  providers: [
    ChatService,
    // Issue 14 — IntentService stays Nest-agnostic in libs/ai (per
    // docs/MODULE_BOUNDARIES.md). Wire it via a factory binding
    // against the global LLM_CLIENT so tests can swap the LlmClient
    // through the same EmbeddingsModule.forRoot() override the chat
    // path already uses.
    {
      provide: IntentService,
      inject: [LLM_CLIENT],
      useFactory: (llm: LlmClient) => new IntentService(llm),
    },
    ChatIntentService,
  ],
  exports: [ChatService, ChatIntentService],
})
export class ChatModule {}

/**
 * Strict integer parse for `MAX_CHAT_REQUESTS_PER_MINUTE` — falls back
 * to 20 on missing / non-integer values, clamps to [1, 1000] so a
 * misconfigured env (e.g., empty, "0", "abc") cannot disable the
 * throttler entirely or run unbounded.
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
