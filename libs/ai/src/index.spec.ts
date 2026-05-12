import * as barrel from './index';

describe('libs/ai barrel', () => {
  it('re-exports the LlmClient surface (LLM_CLIENT, EMBEDDING_DIMENSIONS, StubLlmClient, OpenAiLlmClient, LlmClientModule)', () => {
    expect(barrel).toHaveProperty('LLM_CLIENT');
    expect(barrel).toHaveProperty('EMBEDDING_DIMENSIONS');
    expect(barrel).toHaveProperty('StubLlmClient');
    expect(barrel).toHaveProperty('OpenAiLlmClient');
    expect(barrel).toHaveProperty('LlmClientModule');
  });

  it('re-exports the RAG prompts + agent surface (Issue 07)', () => {
    expect(barrel).toHaveProperty('RAG_SYSTEM_PROMPT');
    expect(barrel).toHaveProperty('RAG_SYSTEM_PROMPT_VERSION');
    expect(barrel).toHaveProperty('buildContextBlock');
    expect(barrel).toHaveProperty('createTaskChatAgent');
  });

  it('re-exports the guardrails surface (Issue 10)', () => {
    expect(barrel).toHaveProperty('detectCanary');
    expect(barrel).toHaveProperty('DEFAULT_CANARY_TOKEN');
    expect(barrel).toHaveProperty('sanitizeChatInput');
    expect(barrel).toHaveProperty('CHAT_INPUT_MAX_LENGTH');
    expect(barrel).toHaveProperty('InputTooLargeError');
    expect(barrel).toHaveProperty('validateOutput');
    expect(barrel).toHaveProperty('OutputValidationError');
    expect(barrel).toHaveProperty('LLM_INVALID_RESPONSE_CODE');
    expect(barrel).toHaveProperty('LlmAuditInterceptor');
    expect(barrel).toHaveProperty('CANARY_FLAGGED_RESPONSE');
    expect(barrel).toHaveProperty('GUARDRAILS_PROMPT_VERSION');
    expect(barrel).toHaveProperty('GUARDRAILS_SYSTEM_BOILERPLATE');
  });

  it('re-exports the standup-report surface (Issue 13)', () => {
    expect(barrel).toHaveProperty('StandupService');
    expect(barrel).toHaveProperty('STANDUP_REPORT_SYSTEM_PROMPT');
    expect(barrel).toHaveProperty('STANDUP_REPORT_PROMPT_VERSION');
    expect(barrel).toHaveProperty('buildStandupUserMessage');
  });
});
