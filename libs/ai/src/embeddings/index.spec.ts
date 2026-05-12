import * as barrel from './index';

describe('libs/ai/src/embeddings barrel', () => {
  it('re-exports the embedding pipeline surfaces (issue 06)', () => {
    expect(barrel).toHaveProperty('EMBEDDING_STORE');
    expect(barrel).toHaveProperty('EmbeddingIndexService');
    expect(barrel).toHaveProperty('InMemoryVectorStore');
    expect(barrel).toHaveProperty('buildTaskCompositeText');
  });
});
