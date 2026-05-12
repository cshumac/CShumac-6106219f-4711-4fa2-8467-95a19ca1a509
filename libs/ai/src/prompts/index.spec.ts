import * as barrel from './index';

describe('libs/ai/prompts barrel', () => {
  it('re-exports the RAG system prompt + context formatter (REQ-AI-RAG-011)', () => {
    expect(barrel).toHaveProperty('RAG_SYSTEM_PROMPT');
    expect(barrel).toHaveProperty('RAG_SYSTEM_PROMPT_VERSION');
    expect(barrel).toHaveProperty('buildContextBlock');
  });

  it('re-exports the standup-report prompt (issue 13)', () => {
    expect(barrel).toHaveProperty('STANDUP_REPORT_SYSTEM_PROMPT');
    expect(barrel).toHaveProperty('STANDUP_REPORT_PROMPT_VERSION');
    expect(barrel).toHaveProperty('buildStandupUserMessage');
    expect(barrel).toHaveProperty('STANDUP_JSON_OPEN');
    expect(barrel).toHaveProperty('STANDUP_JSON_CLOSE');
  });
});
