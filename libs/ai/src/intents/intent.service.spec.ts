import { z } from 'zod';
import {
  ChatTaskIntentSchema,
  CreateTaskIntentSchema,
  IntentService,
} from './intent.service';
import type { LlmClient, StructuredOptions } from '../llm/llm-client';

/**
 * Build a draft object with all six fields present (`title` plus the five
 * nullable optionals), accepting overrides. With OpenAI structured-output
 * strict mode the wire shape requires every property to appear in the
 * response — `nullable()` (not `nullish()`) is what `z.toJSONSchema`
 * lowers into the right `required` list, so the schema parse mirrors that
 * contract: a draft missing `description`/`category`/etc. is rejected.
 */
function fullDraft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'X',
    description: null,
    category: null,
    priority: null,
    tags: null,
    estimatedEffort: null,
    ...overrides,
  };
}

function fullUpdateChanges(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    title: null,
    description: null,
    category: null,
    priority: null,
    tags: null,
    estimatedEffort: null,
    status: null,
    assigneeId: null,
    ...overrides,
  };
}

class FakeLlm implements Partial<LlmClient> {
  public lastCall: StructuredOptions<unknown> | null = null;
  constructor(private readonly canned: unknown = undefined) {}

  async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
    this.lastCall = opts as StructuredOptions<unknown>;
    if (this.canned !== undefined) {
      return opts.schema.parse(this.canned) as T;
    }
    return opts.schema.parse({
      intent: 'create_task',
      draft: {
        title: 'Fix the SSL cert',
        description: null,
        category: 'Engineering',
        priority: 'high',
        tags: ['security', 'infra', 'ssl'],
        estimatedEffort: 2,
      },
    }) as T;
  }
}

class RawLlm implements Partial<LlmClient> {
  constructor(private readonly raw: unknown) {}
  async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
    return opts.schema.parse(this.raw) as T;
  }
}

describe('ChatTaskIntentSchema (Zod, flat shape — OpenAI structured-output strict mode requires `type: "object"` at the root, so the discriminated union was flattened to a single object with `draft: nullable()`. Conditional intent/draft invariants are enforced at the call site in IntentService.classify.)', () => {
  it('accepts a create_task with a fully-formed draft', () => {
    const ok = ChatTaskIntentSchema.parse({
      intent: 'create_task',
      draft: {
        title: 'Fix the SSL cert',
        description: 'staging',
        category: 'Engineering',
        priority: 'high',
        tags: ['security', 'infra'],
        estimatedEffort: 2,
      },
    });
    expect(ok.intent).toBe('create_task');
    expect(ok.draft).not.toBeNull();
    const draft = ok.draft as Record<string, unknown>;
    expect(draft['title']).toBe('Fix the SSL cert');
    expect(draft['priority']).toBe('high');
  });

  it('accepts a create_task with only the title populated when the rest are null (every field is required+nullable so OpenAI structured-output strict mode includes every key in `required`)', () => {
    const ok = ChatTaskIntentSchema.parse({
      intent: 'create_task',
      draft: fullDraft({ title: 'X' }),
    });
    expect(ok.intent).toBe('create_task');
    const draft = ok.draft as Record<string, unknown>;
    expect(draft['title']).toBe('X');
    expect(draft['description']).toBeNull();
    expect(draft['priority']).toBeNull();
  });

  it('rejects a create_task draft that omits a required nullable field (description must be present, even if null)', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({
        intent: 'create_task',
        draft: { title: 'X' }, // missing the other 5 nullable fields
      }),
    ).toThrow();
  });

  it('accepts a query with draft: null (the wire shape strict mode requires)', () => {
    const ok = ChatTaskIntentSchema.parse({ intent: 'query', draft: null });
    expect(ok.intent).toBe('query');
    expect(ok.draft).toBeNull();
  });

  it('accepts an update_task with a concrete task id and at least one non-null change', () => {
    const ok = ChatTaskIntentSchema.parse({
      intent: 'update_task',
      draft: {
        taskId: 'task-123',
        changes: fullUpdateChanges({ status: 'done' }),
      },
    });
    expect(ok.intent).toBe('update_task');
    expect(ok.draft).not.toBeNull();
  });

  it('rejects an update_task draft that has no concrete changes', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({
        intent: 'update_task',
        draft: {
          taskId: 'task-123',
          changes: fullUpdateChanges(),
        },
      }),
    ).toThrow();
  });

  it('accepts a delete_task with a concrete task id', () => {
    const ok = ChatTaskIntentSchema.parse({
      intent: 'delete_task',
      draft: { taskId: 'task-123' },
    });
    expect(ok.intent).toBe('delete_task');
  });

  it('rejects an unknown intent value', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({ intent: 'refine_draft', draft: null }),
    ).toThrow();
  });

  it('accepts a create_task with draft: null at the SCHEMA level — the call site in IntentService.classify enforces "create_task ⇒ draft non-null" and throws ZodError there', () => {
    const ok = ChatTaskIntentSchema.parse({
      intent: 'create_task',
      draft: null,
    });
    expect(ok.intent).toBe('create_task');
    expect(ok.draft).toBeNull();
  });

  it('rejects a create_task with an empty draft.title (the title is the one non-null-required field on every draft)', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({
        intent: 'create_task',
        draft: fullDraft({ title: '' }),
      }),
    ).toThrow();
  });

  it('rejects a capitalized priority — TaskService.create only accepts lowercase', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({
        intent: 'create_task',
        draft: fullDraft({ priority: 'High' }),
      }),
    ).toThrow();
  });

  it('rejects a draft.tags array longer than 6 entries', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({
        intent: 'create_task',
        draft: fullDraft({ tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }),
      }),
    ).toThrow();
  });

  it('rejects a non-integer estimatedEffort', () => {
    expect(() =>
      ChatTaskIntentSchema.parse({
        intent: 'create_task',
        draft: fullDraft({ estimatedEffort: 1.5 }),
      }),
    ).toThrow();
  });

  it('keeps the legacy CreateTaskIntentSchema export as an alias for callers outside this module', () => {
    expect(CreateTaskIntentSchema).toBe(ChatTaskIntentSchema);
  });
});

describe('IntentService (issue 14 — chat-create classification)', () => {
  it('passes the create-task system prompt + JSON-stringified user message + schema to llm.generateStructured', async () => {
    const llm = new FakeLlm();
    const svc = new IntentService(llm as unknown as LlmClient);
    await svc.classify('Create a task to fix the SSL cert');
    expect(llm.lastCall).not.toBeNull();
    expect(llm.lastCall?.schemaName).toBe('CreateTaskIntent');
    expect(llm.lastCall?.system).toContain('TurboVets');
    expect(llm.lastCall?.user).toContain(
      '"message":"Create a task to fix the SSL cert"',
    );
    expect(llm.lastCall?.schema).toBe(CreateTaskIntentSchema);
  });

  it('returns the LLM\'s validated create_task classification verbatim when it parses', async () => {
    const llm = new FakeLlm();
    const svc = new IntentService(llm as unknown as LlmClient);
    const out = await svc.classify('Create a task to fix the SSL cert');
    expect(out.intent).toBe('create_task');
    if (out.intent === 'create_task') {
      expect(out.draft.title).toBe('Fix the SSL cert');
      expect(out.draft.priority).toBe('high');
      expect(out.draft.tags).toEqual(['security', 'infra', 'ssl']);
    }
  });

  it('returns query when the LLM classifies the message as a non-create question (drops the wire-level draft:null projection)', async () => {
    // Wire shape from the model is `{intent:'query', draft:null}` (strict
    // mode requires draft to be present). The classify() projection drops
    // the `draft` key so the public ChatIntentResponse stays a clean union.
    const canned = { intent: 'query' as const, draft: null };
    const llm = new FakeLlm(canned);
    const svc = new IntentService(llm as unknown as LlmClient);
    const out = await svc.classify('What tasks do I have?');
    expect(out).toEqual({ intent: 'query' });
    // The `draft` key must not appear at all on the projected response.
    expect('draft' in out).toBe(false);
  });

  it('returns update_task with a taskId and projected UpdateTaskDto changes', async () => {
    const llm = new FakeLlm({
      intent: 'update_task',
      draft: {
        taskId: 'task-123',
        changes: fullUpdateChanges({
          title: 'Fix the SSL cert today',
          status: 'done',
        }),
      },
    });
    const svc = new IntentService(llm as unknown as LlmClient);
    const out = await svc.classify('Mark task task-123 done');
    expect(out).toEqual({
      intent: 'update_task',
      draft: {
        taskId: 'task-123',
        changes: {
          title: 'Fix the SSL cert today',
          status: 'done',
        },
      },
    });
  });

  it('returns delete_task with only the concrete taskId', async () => {
    const llm = new FakeLlm({
      intent: 'delete_task',
      draft: { taskId: 'task-123' },
    });
    const svc = new IntentService(llm as unknown as LlmClient);
    const out = await svc.classify('Delete task task-123');
    expect(out).toEqual({
      intent: 'delete_task',
      draft: { taskId: 'task-123' },
    });
  });

  it('keeps destructive messages without a concrete taskId on the query branch', async () => {
    const llm = new FakeLlm({ intent: 'query' as const, draft: null });
    const svc = new IntentService(llm as unknown as LlmClient);
    await expect(svc.classify('Delete the overdue task')).resolves.toEqual({
      intent: 'query',
    });
  });

  it('propagates a Zod validation failure (issue 10 scenario 6 — malformed structured payload)', async () => {
    class BadLlm implements Partial<LlmClient> {
      async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
        return opts.schema.parse({
          intent: 'create_task',
          // empty title — every other required nullable field present.
          draft: fullDraft({ title: '' }),
        }) as T;
      }
    }
    const svc = new IntentService(new BadLlm() as unknown as LlmClient);
    await expect(svc.classify('whatever')).rejects.toBeInstanceOf(z.ZodError);
  });

  it('throws ZodError at the call site when the model returns intent=create_task with draft=null (the schema accepts this so the OpenAI strict-mode wire shape holds; IntentService re-validates and fails it as a malformed structured payload)', async () => {
    const llm = new RawLlm({ intent: 'create_task', draft: null });
    const svc = new IntentService(llm as unknown as LlmClient);
    await expect(svc.classify('Create a task')).rejects.toBeInstanceOf(
      z.ZodError,
    );
  });

  it('throws ZodError when the model returns intent=update_task with draft=null', async () => {
    const llm = new RawLlm({ intent: 'update_task', draft: null });
    const svc = new IntentService(llm as unknown as LlmClient);
    await expect(svc.classify('Update task task-123')).rejects.toBeInstanceOf(
      z.ZodError,
    );
  });

  it('exposes the prompt version so audit rows can stamp it', () => {
    const svc = new IntentService({} as LlmClient);
    expect(svc.promptVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('exposes the schema name (matches the OpenAI structured-output binding)', () => {
    const svc = new IntentService({} as LlmClient);
    expect(svc.schemaName).toBe('CreateTaskIntent');
  });
});
