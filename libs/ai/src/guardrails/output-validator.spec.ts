import { z } from 'zod';
import { OutputValidationError, validateOutput } from './output-validator';

describe('validateOutput', () => {
  const TaskSuggestion = z.object({
    category: z.string(),
    priority: z.enum(['low', 'medium', 'high']),
    tags: z.array(z.string()),
    estimatedEffort: z.number(),
  });

  it('returns the parsed value on a happy path', () => {
    const out = validateOutput({
      schema: TaskSuggestion,
      raw: {
        category: 'Work',
        priority: 'medium',
        tags: ['a'],
        estimatedEffort: 1,
      },
      schemaName: 'TaskSuggestion',
    });
    expect(out.category).toBe('Work');
    expect(out.priority).toBe('medium');
  });

  it('throws OutputValidationError when raw is missing a required field', () => {
    expect(() =>
      validateOutput({
        schema: TaskSuggestion,
        raw: { category: 'Work', priority: 'medium', tags: ['a'] },
        schemaName: 'TaskSuggestion',
      }),
    ).toThrow(OutputValidationError);
  });

  it('throws OutputValidationError when raw is null / not an object', () => {
    expect(() =>
      validateOutput({
        schema: TaskSuggestion,
        raw: null,
        schemaName: 'TaskSuggestion',
      }),
    ).toThrow(OutputValidationError);
    expect(() =>
      validateOutput({
        schema: TaskSuggestion,
        raw: 'not an object',
        schemaName: 'TaskSuggestion',
      }),
    ).toThrow(OutputValidationError);
  });

  it('throws OutputValidationError on enum mismatch', () => {
    expect(() =>
      validateOutput({
        schema: TaskSuggestion,
        raw: {
          category: 'Work',
          priority: 'urgent', // not in enum
          tags: [],
          estimatedEffort: 1,
        },
        schemaName: 'TaskSuggestion',
      }),
    ).toThrow(OutputValidationError);
  });

  it('OutputValidationError carries `schemaName` and a stable code "llm_invalid_response"', () => {
    let caught: OutputValidationError | undefined;
    try {
      validateOutput({
        schema: TaskSuggestion,
        raw: {},
        schemaName: 'TaskSuggestion',
      });
    } catch (err) {
      caught = err as OutputValidationError;
    }
    expect(caught).toBeInstanceOf(OutputValidationError);
    expect(caught?.code).toBe('llm_invalid_response');
    expect(caught?.schemaName).toBe('TaskSuggestion');
    expect(caught?.cause).toBeDefined();
  });

  it('parses raw JSON strings before validating (so a model returning a JSON-encoded string still validates)', () => {
    const out = validateOutput({
      schema: TaskSuggestion,
      raw: '{"category":"Work","priority":"low","tags":[],"estimatedEffort":1}',
      schemaName: 'TaskSuggestion',
    });
    expect(out.category).toBe('Work');
  });

  it('throws OutputValidationError when raw is a non-JSON string', () => {
    expect(() =>
      validateOutput({
        schema: TaskSuggestion,
        raw: 'not json at all{',
        schemaName: 'TaskSuggestion',
      }),
    ).toThrow(OutputValidationError);
  });
});
