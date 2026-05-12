import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DEFAULT_CANARY_TOKEN,
  LlmAuditInterceptor,
  type LlmInteractionSink,
} from '@turbo-vets-init/ai';
import {
  AUDIT_LOGGER,
  type AuditLogger,
} from '@turbo-vets-init/auth';
import { AuditModule } from '../audit/audit.module';
import { LlmInteraction } from './llm-interaction.entity';
import { LlmInteractionsController } from './llm-interactions.controller';
import { LlmInteractionsService } from './llm-interactions.service';
import { TypeormLlmInteractionSink } from './typeorm-llm-interaction-sink';

/**
 * Provider token for the singleton `LlmAuditInterceptor`. Injected by
 * `ChatService` so every chat round-trip can call `guard()` before the
 * response leaves the controller.
 */
export const LLM_AUDIT_INTERCEPTOR = Symbol('LLM_AUDIT_INTERCEPTOR');

/**
 * Wires the `LlmInteraction` TypeORM entity, the
 * `TypeormLlmInteractionSink`, and the singleton `LlmAuditInterceptor`
 * (configured with the env-driven `CANARY_TOKEN` and the live
 * `AuditLogger`). `ChatModule` imports this module and injects
 * `LLM_AUDIT_INTERCEPTOR` to apply canary detection + persistence on
 * every JSON / SSE chat turn.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([LlmInteraction]),
    ConfigModule,
    AuditModule, // exports AUDIT_LOGGER
  ],
  controllers: [LlmInteractionsController],
  providers: [
    TypeormLlmInteractionSink,
    LlmInteractionsService,
    {
      provide: LLM_AUDIT_INTERCEPTOR,
      inject: [TypeormLlmInteractionSink, AUDIT_LOGGER, ConfigService],
      useFactory: (
        sink: LlmInteractionSink,
        audit: AuditLogger,
        config: ConfigService,
      ) => {
        // REC2-10 codex high #6 closure: when LLM_USE_REAL=1 the
        // deployment MUST provide its own high-entropy CANARY_TOKEN.
        // The shipped DEFAULT_CANARY_TOKEN is committed to source —
        // a real-OpenAI deployment that falls back to it gives an
        // attacker a known marker they can explicitly avoid emitting,
        // defeating the substring detector. Stub / dev / test paths
        // (LLM_USE_REAL unset or '0') keep the default for fixture
        // determinism.
        const useReal = config.get<string>('LLM_USE_REAL') === '1';
        const explicit = config.get<string>('CANARY_TOKEN');
        if (useReal && (explicit === undefined || explicit === DEFAULT_CANARY_TOKEN)) {
          throw new Error(
            'LlmModule: LLM_USE_REAL=1 requires a deployment-specific CANARY_TOKEN env var (not the shipped default). Set CANARY_TOKEN to a high-entropy random string before starting the API.',
          );
        }
        const canaryToken = explicit ?? DEFAULT_CANARY_TOKEN;
        return new LlmAuditInterceptor({
          canaryToken,
          interactions: sink,
          audit,
        });
      },
    },
  ],
  exports: [
    LLM_AUDIT_INTERCEPTOR,
    TypeormLlmInteractionSink,
    LlmInteractionsService,
  ],
})
export class LlmModule {}
