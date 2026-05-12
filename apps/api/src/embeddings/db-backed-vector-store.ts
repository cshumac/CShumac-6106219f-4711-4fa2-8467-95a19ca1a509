import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EmbeddingMatch,
  type EmbeddingRecord,
  type EmbeddingScope,
  type EmbeddingStore,
  InMemoryVectorStore,
} from '@turbo-vets-init/ai';
import { Repository } from 'typeorm';
import { TaskEmbedding } from './task-embedding.entity';

/**
 * Production `EmbeddingStore` for `apps/api`. Composes `InMemoryVectorStore`
 * (fast cosine sort, RBAC filter at the candidate-set boundary) with a
 * write-through to the `task_embeddings` table so a process restart does
 * not lose the index — `onModuleInit` hydrates the in-memory mirror from
 * the DB before requests start serving.
 */
@Injectable()
export class DbBackedVectorStore implements EmbeddingStore, OnModuleInit {
  private readonly mirror = new InMemoryVectorStore();

  constructor(
    @InjectRepository(TaskEmbedding)
    private readonly rows: Repository<TaskEmbedding>,
  ) {}

  async onModuleInit(): Promise<void> {
    const persisted = await this.rows.find();
    for (const row of persisted) {
      await this.mirror.upsert(toRecord(row));
    }
  }

  async upsert(record: EmbeddingRecord): Promise<void> {
    await this.rows.save(this.rows.create(toEntity(record)));
    await this.mirror.upsert(record);
  }

  async delete(taskId: string): Promise<void> {
    await this.rows.delete({ taskId });
    await this.mirror.delete(taskId);
  }

  async list(): Promise<readonly EmbeddingRecord[]> {
    return this.mirror.list();
  }

  async searchByVector(
    vector: number[],
    scope: EmbeddingScope,
    k: number,
  ): Promise<EmbeddingMatch[]> {
    return this.mirror.searchByVector(vector, scope, k);
  }

  /** Test-only: drop the in-memory mirror so we can verify hydrate-on-init. */
  clearMirror(): void {
    this.mirror.clear();
  }
}

function toEntity(r: EmbeddingRecord): Partial<TaskEmbedding> {
  return {
    taskId: r.taskId,
    orgId: r.orgId,
    role: r.role,
    assigneeId: r.assigneeId,
    vector: r.vector,
  };
}

function toRecord(row: TaskEmbedding): EmbeddingRecord {
  return {
    taskId: row.taskId,
    orgId: row.orgId,
    role: row.role,
    assigneeId: row.assigneeId,
    vector: row.vector,
  };
}
