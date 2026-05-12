import * as barrel from './index';

describe('libs/ai/rag barrel', () => {
  it('re-exports the TaskChatAgent factory (Issue 07)', () => {
    expect(barrel).toHaveProperty('createTaskChatAgent');
  });
});
