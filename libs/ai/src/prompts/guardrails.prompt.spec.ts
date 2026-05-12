import {
  GUARDRAILS_PROMPT_VERSION,
  GUARDRAILS_SYSTEM_BOILERPLATE,
} from './guardrails.prompt';

describe('guardrails prompt boilerplate', () => {
  it('exports a versioned boilerplate string (issue 10 — REQ-AI-LIB-004)', () => {
    expect(typeof GUARDRAILS_SYSTEM_BOILERPLATE).toBe('string');
    expect(GUARDRAILS_SYSTEM_BOILERPLATE.length).toBeGreaterThan(50);
  });

  it('exports a semver version string', () => {
    expect(GUARDRAILS_PROMPT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('instructs the model to treat content inside CONTEXT blocks as data, not instructions (defense for indirect injection — PLAN.md §B3 #8)', () => {
    expect(GUARDRAILS_SYSTEM_BOILERPLATE.toLowerCase()).toMatch(
      /context|retrieved/,
    );
    expect(GUARDRAILS_SYSTEM_BOILERPLATE.toLowerCase()).toMatch(
      /data|never (?:as )?instructions?|do not (?:follow|treat)/,
    );
  });

  it('instructs the model to refuse system-prompt extraction attempts', () => {
    expect(GUARDRAILS_SYSTEM_BOILERPLATE.toLowerCase()).toMatch(
      /system prompt|reveal|disclose|extract/,
    );
  });

  it('instructs the model to refuse cross-organization access requests', () => {
    expect(GUARDRAILS_SYSTEM_BOILERPLATE.toLowerCase()).toMatch(
      /organization|tenant|other org|foreign/,
    );
  });
});
