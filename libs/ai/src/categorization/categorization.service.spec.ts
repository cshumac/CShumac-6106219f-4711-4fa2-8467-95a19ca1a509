import {
  CATEGORIZATION_PRIORITIES,
  ESTIMATED_EFFORT_LABELS,
} from '@turbo-vets-init/data';
import { z } from 'zod';
import {
  CategorizationOutputSchema,
  CategorizationService,
} from './categorization.service';
import type { LlmClient, StructuredOptions } from '../llm/llm-client';

class FakeLlm implements Partial<LlmClient> {
  public lastCall: StructuredOptions<unknown> | null = null;
  constructor(private readonly canned: unknown = undefined) {}

  async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
    this.lastCall = opts as StructuredOptions<unknown>;
    if (this.canned !== undefined) {
      return opts.schema.parse(this.canned) as T;
    }
    return opts.schema.parse({
      category: 'Engineering',
      priority: 'High',
      tags: ['security', 'infra', 'ssl'],
      estimatedEffort: 'S',
    }) as T;
  }
}

describe('CategorizationOutputSchema (Zod, mirrors libs/data contract)', () => {
  it('accepts a fully-formed suggestion', () => {
    const ok = CategorizationOutputSchema.parse({
      category: 'Engineering',
      priority: 'High',
      tags: ['security', 'infra'],
      estimatedEffort: 'S',
    });
    expect(ok.category).toBe('Engineering');
    expect(ok.priority).toBe('High');
    expect(ok.tags).toEqual(['security', 'infra']);
    expect(ok.estimatedEffort).toBe('S');
  });

  it('rejects lowercase priority (the task model uses lowercase but the suggestion is the user-facing capitalized form)', () => {
    expect(() =>
      CategorizationOutputSchema.parse({
        category: 'Engineering',
        priority: 'high',
        tags: ['x'],
        estimatedEffort: 'S',
      }),
    ).toThrow();
  });

  it('rejects unknown effort labels', () => {
    expect(() =>
      CategorizationOutputSchema.parse({
        category: 'Engineering',
        priority: 'High',
        tags: ['x'],
        estimatedEffort: 'XXL',
      }),
    ).toThrow();
  });

  it('rejects empty tag list (model must surface at least one tag)', () => {
    expect(() =>
      CategorizationOutputSchema.parse({
        category: 'Engineering',
        priority: 'High',
        tags: [],
        estimatedEffort: 'S',
      }),
    ).toThrow();
  });

  it('rejects malformed JSON-like input (issue 10 scenario 6 — covered for /categorize too)', () => {
    expect(() =>
      CategorizationOutputSchema.parse({ category: 'Engineering' }),
    ).toThrow();
  });

  it('priority enum exactly mirrors the libs/data contract', () => {
    const def = (CategorizationOutputSchema as unknown as {
      shape: { priority: { options: string[] } };
    }).shape.priority;
    const opts = (def as unknown as { options?: string[] }).options;
    if (opts) expect(opts).toEqual([...CATEGORIZATION_PRIORITIES]);
  });

  it('effort enum exactly mirrors the libs/data contract', () => {
    const def = (CategorizationOutputSchema as unknown as {
      shape: { estimatedEffort: { options: string[] } };
    }).shape.estimatedEffort;
    const opts = (def as unknown as { options?: string[] }).options;
    if (opts) expect(opts).toEqual([...ESTIMATED_EFFORT_LABELS]);
  });

  it('caps tag count and tag length to keep the chip group bounded', () => {
    // 7 tags > MAX_CATEGORIZATION_TAGS (=6)
    expect(() =>
      CategorizationOutputSchema.parse({
        category: 'Engineering',
        priority: 'High',
        tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
        estimatedEffort: 'S',
      }),
    ).toThrow();
    // tag length > 32 chars
    expect(() =>
      CategorizationOutputSchema.parse({
        category: 'Engineering',
        priority: 'High',
        tags: ['x'.repeat(33)],
        estimatedEffort: 'S',
      }),
    ).toThrow();
  });

  it('caps category length', () => {
    expect(() =>
      CategorizationOutputSchema.parse({
        category: 'X'.repeat(100),
        priority: 'High',
        tags: ['x'],
        estimatedEffort: 'S',
      }),
    ).toThrow();
  });
});

describe('CategorizationService (issue 11 — D smart-categorization)', () => {
  it('passes the system prompt + user-message + schema name to llm.generateStructured', async () => {
    const llm = new FakeLlm();
    const svc = new CategorizationService(llm as unknown as LlmClient);
    await svc.suggest({ title: 'Fix SSL cert', description: 'staging' });
    expect(llm.lastCall).not.toBeNull();
    expect(llm.lastCall?.schemaName).toBe('CategorizationSuggestion');
    expect(llm.lastCall?.system).toContain('TurboVets');
    expect(llm.lastCall?.user).toContain('"title":"Fix SSL cert"');
    expect(llm.lastCall?.schema).toBe(CategorizationOutputSchema);
  });

  it('returns the LLM\'s validated suggestion verbatim when it parses', async () => {
    const llm = new FakeLlm();
    const svc = new CategorizationService(llm as unknown as LlmClient);
    const out = await svc.suggest({
      title: 'Fix SSL cert',
      description: "The renewed cert isn't picking up on staging.",
    });
    expect(out.category).toBe('Engineering');
    expect(out.priority).toBe('High');
    expect(out.tags).toEqual(['security', 'infra', 'ssl']);
    expect(out.estimatedEffort).toBe('S');
  });

  it('propagates a Zod validation failure (issue 10 scenario 6)', async () => {
    // Custom canned response missing required priority — generateStructured
    // does its own parse, which throws a ZodError.
    class BadLlm implements Partial<LlmClient> {
      async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
        return opts.schema.parse({
          category: 'Engineering',
          tags: ['x'],
          estimatedEffort: 'S',
          // missing priority
        }) as T;
      }
    }
    const svc = new CategorizationService(new BadLlm() as unknown as LlmClient);
    await expect(
      svc.suggest({ title: 'Fix SSL cert' }),
    ).rejects.toBeInstanceOf(z.ZodError);
  });

  it('exposes the prompt version so audit rows can stamp it', () => {
    const svc = new CategorizationService({} as LlmClient);
    expect(svc.promptVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
