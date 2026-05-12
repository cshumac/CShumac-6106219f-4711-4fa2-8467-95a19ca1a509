import { CreateTaskIntentSchema } from '../intents/intent.service';
import { OpenAiLlmClient } from './openai-llm-client';

describe('OpenAiLlmClient (real, only constructed when LLM_USE_REAL=1)', () => {
  it('implements the LlmClient surface (chat, chatStream, generateStructured, embed, embedBatch)', () => {
    // Construct without making any network calls — just verifying the shape.
    const client = new OpenAiLlmClient({
      apiKey: 'test-no-network-needed',
      chatModel: 'gpt-4.1-mini',
      embeddingModel: 'text-embedding-3-small',
    });
    expect(typeof client.chat).toBe('function');
    expect(typeof client.chatStream).toBe('function');
    expect(typeof client.generateStructured).toBe('function');
    expect(typeof client.embed).toBe('function');
    expect(typeof client.embedBatch).toBe('function');
  });

  it('throws on construction when apiKey is missing (fail-fast)', () => {
    expect(
      () =>
        new OpenAiLlmClient({
          apiKey: '',
          chatModel: 'gpt-4.1-mini',
          embeddingModel: 'text-embedding-3-small',
        }),
    ).toThrow(/api.*key/i);
  });
});

/**
 * Real-mode regression test for the issue-15 schema-shape fix. Pre-fix,
 * `CreateTaskIntentSchema` was a `z.discriminatedUnion('intent', […])`
 * which lowered via `z.toJSONSchema` to `oneOf` at the root, and the
 * OpenAI structured-output strict mode rejected it with:
 *   400 BadRequestError: Invalid schema for response_format
 *   'CreateTaskIntent': schema must be a JSON Schema of 'type: "object"',
 *   got 'type: "None"'.
 *
 * The flat schema (single object with `draft: nullable()`) lowers to
 * `type: "object"` and the API accepts it. This spec exercises the live
 * API to lock in that contract.
 *
 * Gated on `LLM_USE_REAL === '1'` AND `OPENAI_API_KEY` (or the legacy
 * `LLM_API_KEY`) being set, so default `npx nx test ai` runs (and CI)
 * stay free / network-free. Cost per run is ≲ $0.01 against gpt-4.1-mini.
 */
const REAL_MODE_ENABLED =
  process.env['LLM_USE_REAL'] === '1' &&
  Boolean(process.env['OPENAI_API_KEY'] ?? process.env['LLM_API_KEY']);

const realDescribe = REAL_MODE_ENABLED ? describe : describe.skip;

realDescribe(
  'OpenAiLlmClient.generateStructured — live-API regression for CreateTaskIntent flat-schema shape (issue 15)',
  () => {
    function makeClient(): OpenAiLlmClient {
      const apiKey =
        process.env['OPENAI_API_KEY'] ?? process.env['LLM_API_KEY'] ?? '';
      return new OpenAiLlmClient({
        apiKey,
        chatModel: process.env['LLM_CHAT_MODEL'] ?? 'gpt-4.1-mini',
        embeddingModel:
          process.env['LLM_EMBEDDING_MODEL'] ?? 'text-embedding-3-small',
      });
    }

    it(
      'classifies a create-task message into intent=create_task with a populated draft',
      async () => {
        const client = makeClient();
        const result = await client.generateStructured({
          system:
            'You are a chat intent classifier. Output an object with keys "intent" (one of "create_task" | "query") and "draft" (the extracted task fields, or null when intent is "query"). Always emit both keys.',
          user: 'User message: Create a task to fix the SSL cert',
          schema: CreateTaskIntentSchema,
          schemaName: 'CreateTaskIntent',
        });
        expect(result.intent).toBe('create_task');
        expect(result.draft).not.toBeNull();
        if (!result.draft || !('title' in result.draft)) {
          throw new Error('expected create_task draft with title');
        }
        expect(typeof result.draft.title).toBe('string');
        expect(result.draft.title.length).toBeGreaterThan(0);
      },
      30_000,
    );

    it(
      'classifies a non-create question into intent=query with draft=null',
      async () => {
        const client = makeClient();
        const result = await client.generateStructured({
          system:
            'You are a chat intent classifier. Output an object with keys "intent" (one of "create_task" | "query") and "draft" (the extracted task fields, or null when intent is "query"). Always emit both keys.',
          user: 'User message: What tasks do I have?',
          schema: CreateTaskIntentSchema,
          schemaName: 'CreateTaskIntent',
        });
        expect(result.intent).toBe('query');
        expect(result.draft).toBeNull();
      },
      30_000,
    );
  },
);
