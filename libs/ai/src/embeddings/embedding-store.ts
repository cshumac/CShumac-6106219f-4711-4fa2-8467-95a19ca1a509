import type { Role } from '@turbo-vets-init/data';

export const EMBEDDING_STORE = Symbol('EMBEDDING_STORE');

/**
 * One row in the vector store. `role` is the CREATOR's role at index time,
 * stored alongside the embedding so RBAC filtering happens at the store
 * layer (provable, not implicit). `assigneeId` enables the Viewer-only
 * filter without a second lookup at retrieval time.
 */
export interface EmbeddingRecord {
  taskId: string;
  orgId: string;
  role: Role;
  assigneeId: string | null;
  vector: number[];
}

/**
 * Pre-resolved RBAC scope for a search. Callers compute `orgIds` from
 * `getEffectiveOrgIds(user, orgLookup)` (libs/auth) so the store stays
 * decoupled from the org-hierarchy lookup.
 */
export interface EmbeddingScope {
  orgIds: string[];
  role: Role;
  userId: string;
}

export interface EmbeddingMatch {
  taskId: string;
  orgId: string;
  similarity: number;
}

export interface EmbeddingStore {
  upsert(record: EmbeddingRecord): Promise<void>;
  delete(taskId: string): Promise<void>;
  list(): Promise<readonly EmbeddingRecord[]>;
  searchByVector(
    vector: number[],
    scope: EmbeddingScope,
    k: number,
  ): Promise<EmbeddingMatch[]>;
}
