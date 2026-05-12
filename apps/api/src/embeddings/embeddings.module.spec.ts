import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import {
  EMBEDDING_STORE,
  EmbeddingIndexService,
  LLM_CLIENT,
  StubLlmClient,
  type EmbeddingStore,
  type LlmClient,
} from '@turbo-vets-init/ai';
import type { Repository } from 'typeorm';
import { DbBackedVectorStore } from './db-backed-vector-store';
import { EmbeddingsModule } from './embeddings.module';
import { TaskEmbedding } from './task-embedding.entity';

describe('EmbeddingsModule', () => {
  it('boots with TypeOrmModule.forFeature, binds EMBEDDING_STORE → DbBackedVectorStore, and provides EmbeddingIndexService', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [TaskEmbedding],
          synchronize: true,
        }),
        EmbeddingsModule,
      ],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: <T>(): T | undefined => undefined,
      } as unknown as ConfigService)
      .compile();
    await moduleRef.init();

    const store = moduleRef.get<EmbeddingStore>(EMBEDDING_STORE);
    expect(store).toBeInstanceOf(DbBackedVectorStore);

    const svc = moduleRef.get(EmbeddingIndexService);
    expect(svc).toBeInstanceOf(EmbeddingIndexService);

    const llm = moduleRef.get<LlmClient>(LLM_CLIENT);
    expect(llm).toBeInstanceOf(StubLlmClient);

    const repo = moduleRef.get<Repository<TaskEmbedding>>(
      getRepositoryToken(TaskEmbedding),
    );
    expect(typeof repo.find).toBe('function');

    await moduleRef.close();
  });
});
