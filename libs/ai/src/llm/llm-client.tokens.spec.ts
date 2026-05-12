import { EMBEDDING_DIMENSIONS, LLM_CLIENT } from './llm-client.tokens';

describe('llm-client.tokens', () => {
  it('LLM_CLIENT is a unique symbol with description', () => {
    expect(typeof LLM_CLIENT).toBe('symbol');
    expect((LLM_CLIENT as symbol).description).toBe('LLM_CLIENT');
  });

  it('EMBEDDING_DIMENSIONS is 1536 (OpenAI text-embedding-3-small default)', () => {
    expect(EMBEDDING_DIMENSIONS).toBe(1536);
  });
});
