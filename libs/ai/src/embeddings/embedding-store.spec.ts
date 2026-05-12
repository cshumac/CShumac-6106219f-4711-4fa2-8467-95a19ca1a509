import { EMBEDDING_STORE } from './embedding-store';

describe('embedding-store contract', () => {
  it('EMBEDDING_STORE is a unique symbol with description', () => {
    expect(typeof EMBEDDING_STORE).toBe('symbol');
    expect((EMBEDDING_STORE as symbol).description).toBe('EMBEDDING_STORE');
  });
});
