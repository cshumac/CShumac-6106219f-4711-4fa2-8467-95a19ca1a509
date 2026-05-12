import { Injectable } from '@nestjs/common';
import type {
  EmbeddingMatch,
  EmbeddingRecord,
  EmbeddingScope,
  EmbeddingStore,
} from './embedding-store';

/**
 * Default `EmbeddingStore` binding. Used directly in libs/ai unit tests
 * and wrapped by the apps/api persisted store (see
 * `apps/api/src/embeddings/db-backed-vector-store.ts` for the
 * write-through DB mirror).
 *
 * RBAC filter is applied BEFORE the cosine sort so foreign-org rows can
 * never bubble up regardless of similarity — see the foreign-org leak
 * test in `embedding-index.service.spec.ts`.
 */
@Injectable()
export class InMemoryVectorStore implements EmbeddingStore {
  private readonly map = new Map<string, EmbeddingRecord>();

  async upsert(record: EmbeddingRecord): Promise<void> {
    this.map.set(record.taskId, { ...record, vector: [...record.vector] });
  }

  async delete(taskId: string): Promise<void> {
    this.map.delete(taskId);
  }

  async list(): Promise<readonly EmbeddingRecord[]> {
    return [...this.map.values()];
  }

  async searchByVector(
    vector: number[],
    scope: EmbeddingScope,
    k: number,
  ): Promise<EmbeddingMatch[]> {
    const orgSet = new Set(scope.orgIds);
    const candidates: EmbeddingMatch[] = [];
    for (const record of this.map.values()) {
      if (!orgSet.has(record.orgId)) continue;
      if (scope.role === 'Viewer' && record.assigneeId !== scope.userId) {
        continue;
      }
      candidates.push({
        taskId: record.taskId,
        orgId: record.orgId,
        similarity: cosineSimilarity(record.vector, vector),
      });
    }
    candidates.sort((a, b) => b.similarity - a.similarity);
    return candidates.slice(0, Math.max(0, k));
  }

  /** Test/diagnostic helper — wipes the store. Not part of the interface. */
  clear(): void {
    this.map.clear();
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}
