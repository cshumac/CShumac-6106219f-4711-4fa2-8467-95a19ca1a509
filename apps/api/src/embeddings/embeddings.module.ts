import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  EMBEDDING_STORE,
  EmbeddingIndexService,
  LlmClientModule,
} from '@turbo-vets-init/ai';
import { DbBackedVectorStore } from './db-backed-vector-store';
import { TaskEmbedding } from './task-embedding.entity';

/**
 * Wires the embedding pipeline for apps/api.
 *
 * - `LlmClientModule.forRoot()` provides `LLM_CLIENT` globally
 *   (StubLlmClient by default; OpenAiLlmClient only when LLM_USE_REAL=1).
 * - `DbBackedVectorStore` is bound as the `EMBEDDING_STORE` singleton —
 *   write-through to the `task_embeddings` table + in-memory mirror.
 * - `EmbeddingIndexService` (libs/ai) is provided here so consumers
 *   (`TasksModule`) get it by importing `EmbeddingsModule`.
 */
@Module({
  imports: [TypeOrmModule.forFeature([TaskEmbedding]), LlmClientModule.forRoot()],
  providers: [
    DbBackedVectorStore,
    { provide: EMBEDDING_STORE, useExisting: DbBackedVectorStore },
    EmbeddingIndexService,
  ],
  exports: [EmbeddingIndexService, EMBEDDING_STORE],
})
export class EmbeddingsModule {}
