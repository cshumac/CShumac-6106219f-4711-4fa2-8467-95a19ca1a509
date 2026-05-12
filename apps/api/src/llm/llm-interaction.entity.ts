import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * One row per LLM round-trip leaving the chat controller boundary,
 * persisted by the `LlmAuditInterceptor` for issue 10's H feature.
 *
 * The `requestSummary` and `responseSummary` columns are TRUNCATED at
 * write time (default 500 chars) by the interceptor — never the full
 * prompt or answer. Two reasons:
 *   1. Audit DB must not become a PII / prompt honeypot.
 *   2. Bounded storage cost per turn — chat answers can run to several
 *      KB and users may exchange thousands of turns.
 *
 * A canary leak is captured as a single boolean column so the
 * `llm_canary_flagged` audit row can be cross-referenced by route +
 * createdAt without fetching the full text.
 */
@Entity({ name: 'llm_interactions' })
export class LlmInteraction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('ix_llm_interactions_user_id')
  @Column({ type: 'varchar', name: 'user_id' })
  userId!: string;

  @Column({ type: 'varchar' })
  route!: string;

  @Column({ type: 'varchar', length: 1024, name: 'request_summary' })
  requestSummary!: string;

  @Column({ type: 'varchar', length: 1024, name: 'response_summary' })
  responseSummary!: string;

  @Index('ix_llm_interactions_canary_flagged')
  @Column({ type: 'boolean', name: 'canary_flagged' })
  canaryFlagged!: boolean;

  @Column({ type: 'integer', name: 'latency_ms' })
  latencyMs!: number;

  @Index('ix_llm_interactions_created_at')
  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
