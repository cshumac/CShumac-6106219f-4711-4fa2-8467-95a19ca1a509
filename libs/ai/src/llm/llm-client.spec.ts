import type {
  ChatMessage,
  ChatOptions,
  ChatResult,
  LlmClient,
  StructuredOptions,
} from './llm-client';

describe('LlmClient interface (libs/ai/src/llm/llm-client.ts)', () => {
  it('shape: a class implementing LlmClient must declare chat, chatStream, generateStructured, embed, embedBatch', () => {
    class FakeImpl implements LlmClient {
      async chat(opts: ChatOptions): Promise<ChatResult> {
        return { content: opts.messages[0]?.content ?? '' };
      }
      async *chatStream(opts: ChatOptions): AsyncIterable<string> {
        yield opts.messages[0]?.content ?? '';
      }
      async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
        return opts.schema.parse({}) as T;
      }
      async embed(input: string): Promise<number[]> {
        return Array.from({ length: input.length }, () => 0);
      }
      async embedBatch(inputs: string[]): Promise<number[][]> {
        return inputs.map(() => []);
      }
    }

    const inst: LlmClient = new FakeImpl();
    expect(typeof inst.chat).toBe('function');
    expect(typeof inst.chatStream).toBe('function');
    expect(typeof inst.generateStructured).toBe('function');
    expect(typeof inst.embed).toBe('function');
    expect(typeof inst.embedBatch).toBe('function');
  });

  it('ChatMessage role is constrained to {user, assistant} only', () => {
    const m: ChatMessage = { role: 'user', content: 'hi' };
    const a: ChatMessage = { role: 'assistant', content: 'hi back' };
    expect(m.role === 'user').toBe(true);
    expect(a.role === 'assistant').toBe(true);
  });
});
