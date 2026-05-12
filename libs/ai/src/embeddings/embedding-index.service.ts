import { Inject, Injectable } from '@nestjs/common';
import type { Role, Task } from '@turbo-vets-init/data';
import type { LlmClient } from '../llm/llm-client';
import { LLM_CLIENT } from '../llm/llm-client.tokens';
import { buildTaskCompositeText } from './composite-text';
import {
  EMBEDDING_STORE,
  type EmbeddingMatch,
  type EmbeddingScope,
  type EmbeddingStore,
} from './embedding-store';

const DEFAULT_TOP_K = 5;
const MIN_TOP_K = 5;
const MAX_TOP_K = 10;

export interface IndexTaskOptions {
  /** Creator's role at index time. Stored as the `role` metadata column. */
  creatorRole: Role;
  /** Optional enriched assignee context for the composite text format. */
  assignee?: {
    displayName: string;
    role: Role;
    orgName: string;
  } | null;
  /**
   * Replace the auto-built composite text with this string before
   * embedding. The `Task` row itself is unchanged in the DB — only
   * the vector stored in `EmbeddingStore` reflects the override.
   *
   * Reserved for deterministic demo seeds (apps/api/src/seed/
   * demo-seed.ts) that need to anchor a specific task to a known
   * demo query phrase. SHA-256 stub vectors are otherwise
   * uncorrelated to query phrasing, so the controller's default
   * top-K=5 cannot guarantee that a thematically-related task
   * appears for an arbitrary natural-language query. With override,
   * the anchored task gets cosine 1.0 against the same query and
   * is top-1 every time.
   *
   * Production task creation MUST NOT pass this — it would store a
   * vector that does not represent the task's actual content.
   */
  compositeTextOverride?: string;
}

/**
 * Indexes Task rows into the configured `EmbeddingStore` using the
 * configured `LlmClient` for embeddings. Wired into `TaskService` from
 * `apps/api/src/tasks/task.service.ts` after every successful create /
 * update / delete (per CLAUDE.md "no TypeORM lifecycle hooks for
 * embeddings" — explicit calls only).
 */
@Injectable()
export class EmbeddingIndexService {
  constructor(
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    @Inject(EMBEDDING_STORE) private readonly store: EmbeddingStore,
  ) {}

  async indexTask(task: Task, opts: IndexTaskOptions): Promise<void> {
    const text =
      opts.compositeTextOverride ??
      buildTaskCompositeText({
        title: task.title,
        description: task.description,
        category: task.category,
        status: task.status,
        createdAt: task.createdAt,
        assignee: opts.assignee ?? null,
        tags: task.tags ?? [],
        activity: [],
      });
    const vector = await this.llm.embed(text);
    await this.store.upsert({
      taskId: task.id,
      orgId: task.orgId,
      role: opts.creatorRole,
      assigneeId: task.assigneeId,
      vector,
    });
  }

  async unindexTask(taskId: string): Promise<void> {
    await this.store.delete(taskId);
  }

  async searchByVector(
    vector: number[],
    scope: EmbeddingScope,
    k: number = DEFAULT_TOP_K,
  ): Promise<EmbeddingMatch[]> {
    const clamped = Math.min(MAX_TOP_K, Math.max(MIN_TOP_K, k));
    return this.store.searchByVector(vector, scope, clamped);
  }

  /** Embed a query string. Used by /chat and /tasks/search?mode=semantic. */
  async embedQuery(text: string): Promise<number[]> {
    return this.llm.embed(text);
  }

  /** Convenience: embed + searchByVector in one call. */
  async searchByText(
    query: string,
    scope: EmbeddingScope,
    k: number = DEFAULT_TOP_K,
  ): Promise<EmbeddingMatch[]> {
    const vector = await this.embedQuery(query);
    return this.searchByVector(vector, scope, k);
  }
}
