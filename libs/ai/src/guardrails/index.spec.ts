import * as barrel from './index';

describe('libs/ai/guardrails barrel', () => {
  it('re-exports the canary-detector surface', () => {
    expect(barrel).toHaveProperty('detectCanary');
    expect(barrel).toHaveProperty('DEFAULT_CANARY_TOKEN');
  });

  it('re-exports the input-sanitizer surface', () => {
    expect(barrel).toHaveProperty('sanitizeChatInput');
    expect(barrel).toHaveProperty('CHAT_INPUT_MAX_LENGTH');
    expect(barrel).toHaveProperty('InputTooLargeError');
  });

  it('re-exports the output-validator surface', () => {
    expect(barrel).toHaveProperty('validateOutput');
    expect(barrel).toHaveProperty('OutputValidationError');
    expect(barrel).toHaveProperty('LLM_INVALID_RESPONSE_CODE');
  });

  it('re-exports the LlmAuditInterceptor surface', () => {
    expect(barrel).toHaveProperty('LlmAuditInterceptor');
    expect(barrel).toHaveProperty('CANARY_FLAGGED_RESPONSE');
  });
});
