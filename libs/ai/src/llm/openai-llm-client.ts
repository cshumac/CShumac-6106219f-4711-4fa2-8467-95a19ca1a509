import OpenAI from 'openai';
import { z } from 'zod';
import type {
  ChatOptions,
  ChatResult,
  LlmClient,
  StructuredOptions,
} from './llm-client';

export interface OpenAiLlmClientOptions {
  apiKey: string;
  chatModel: string;
  embeddingModel: string;
}

const DEFAULT_TEMPERATURE = 0.2;

/**
 * Real OpenAI implementation. Constructed by `LlmClientModule` ONLY when
 * `LLM_USE_REAL=1`. All other code paths receive `StubLlmClient`. This is
 * the single allowed importer of the `openai` package per
 * `docs/MODULE_BOUNDARIES.md`.
 */
export class OpenAiLlmClient implements LlmClient {
  private readonly client: OpenAI;

  constructor(private readonly opts: OpenAiLlmClientOptions) {
    if (!opts.apiKey) {
      throw new Error(
        'OpenAiLlmClient: apiKey is required (set LLM_API_KEY or OPENAI_API_KEY).',
      );
    }
    this.client = new OpenAI({ apiKey: opts.apiKey });
  }

  async chat(opts: ChatOptions): Promise<ChatResult> {
    const completion = await this.client.chat.completions.create(
      {
        model: opts.model ?? this.opts.chatModel,
        temperature: opts.temperature ?? DEFAULT_TEMPERATURE,
        messages: this.buildMessages(opts),
        stream: false,
      },
      // REC2-08 #3 — propagate caller cancellation into the OpenAI fetch.
      opts.signal ? { signal: opts.signal } : undefined,
    );
    const content = completion.choices[0]?.message?.content ?? '';
    return { content };
  }

  async *chatStream(opts: ChatOptions): AsyncIterable<string> {
    if (opts.signal?.aborted) return;
    const stream = await this.client.chat.completions.create(
      {
        model: opts.model ?? this.opts.chatModel,
        temperature: opts.temperature ?? DEFAULT_TEMPERATURE,
        messages: this.buildMessages(opts),
        stream: true,
      },
      opts.signal ? { signal: opts.signal } : undefined,
    );
    for await (const event of stream) {
      if (opts.signal?.aborted) return;
      const delta = event.choices[0]?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) yield delta;
    }
  }

  async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
    const jsonSchema = z.toJSONSchema(opts.schema);
    const completion = await this.client.chat.completions.create({
      model: opts.model ?? this.opts.chatModel,
      temperature: 0,
      messages: [
        ...(opts.system ? [{ role: 'system' as const, content: opts.system }] : []),
        { role: 'user' as const, content: opts.user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: opts.schemaName,
          schema: jsonSchema as Record<string, unknown>,
          strict: true,
        },
      },
    });
    const raw = completion.choices[0]?.message?.content ?? '';
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(
        `OpenAiLlmClient.generateStructured: model returned non-JSON content for schema "${opts.schemaName}".`,
      );
    }
    return opts.schema.parse(parsed) as T;
  }

  async embed(input: string): Promise<number[]> {
    const res = await this.client.embeddings.create({
      model: this.opts.embeddingModel,
      input,
    });
    return res.data[0]?.embedding ?? [];
  }

  async embedBatch(inputs: string[]): Promise<number[][]> {
    if (inputs.length === 0) return [];
    const res = await this.client.embeddings.create({
      model: this.opts.embeddingModel,
      input: inputs,
    });
    return res.data.map((d) => d.embedding);
  }

  private buildMessages(opts: ChatOptions) {
    const system = opts.system
      ? [{ role: 'system' as const, content: opts.system }]
      : [];
    const conversation = opts.messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    return [...system, ...conversation];
  }
}
