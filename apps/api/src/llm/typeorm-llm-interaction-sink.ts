import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  LlmInteractionRecord,
  LlmInteractionSink,
} from '@turbo-vets-init/ai';
import { Repository } from 'typeorm';
import { LlmInteraction } from './llm-interaction.entity';

/**
 * Concrete `LlmInteractionSink` over a TypeORM repository on the
 * `llm_interactions` table. apps/api binds this to the
 * `LlmAuditInterceptor` factory in `LlmModule`. Truncation has already
 * happened upstream in the interceptor — the sink writes verbatim.
 */
@Injectable()
export class TypeormLlmInteractionSink implements LlmInteractionSink {
  constructor(
    @InjectRepository(LlmInteraction)
    private readonly rows: Repository<LlmInteraction>,
  ) {}

  async record(entry: LlmInteractionRecord): Promise<void> {
    const row = this.rows.create({
      userId: entry.userId,
      route: entry.route,
      requestSummary: entry.requestSummary,
      responseSummary: entry.responseSummary,
      canaryFlagged: entry.canaryFlagged,
      latencyMs: entry.latencyMs,
      createdAt: entry.createdAt,
    });
    await this.rows.save(row);
  }
}
