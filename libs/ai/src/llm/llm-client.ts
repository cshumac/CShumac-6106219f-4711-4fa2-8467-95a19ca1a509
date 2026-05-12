import type { ZodType } from 'zod';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  system?: string;
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  /**
   * Optional cancellation handle. When provided, `chatStream` consumers
   * MUST stop yielding and `chat` consumers MUST short-circuit if the
   * signal fires. Threaded end-to-end so a client disconnect on the
   * `?stream=1` path tears down the OpenAI request instead of leaving
   * tokens generating into a closed socket (REC2-08 #3).
   */
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string;
}

export interface StructuredOptions<T> {
  system?: string;
  user: string;
  schema: ZodType<T>;
  schemaName: string;
  model?: string;
}

/**
 * Provider-agnostic LLM contract. The default binding is `StubLlmClient`;
 * `OpenAiLlmClient` is only constructed when `LLM_USE_REAL=1`. Controllers
 * and services depend on this interface, never on the `openai` package.
 */
export interface LlmClient {
  chat(opts: ChatOptions): Promise<ChatResult>;
  chatStream(opts: ChatOptions): AsyncIterable<string>;
  generateStructured<T>(opts: StructuredOptions<T>): Promise<T>;
  embed(input: string): Promise<number[]>;
  embedBatch(inputs: string[]): Promise<number[][]>;
}
