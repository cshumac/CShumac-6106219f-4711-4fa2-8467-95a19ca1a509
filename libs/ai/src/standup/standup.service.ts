import type { LlmClient } from '../llm/llm-client';
import {
  STANDUP_REPORT_PROMPT_VERSION,
  STANDUP_REPORT_SYSTEM_PROMPT,
  buildStandupUserMessage,
  type StandupGenerationInput,
} from '../prompts/standup-report.prompt';

/**
 * Plain class (not `@Injectable`) — `libs/ai` stays Nest-agnostic per
 * `docs/MODULE_BOUNDARIES.md`. apps/api wires this via a factory provider
 * in `ReportsModule` and injects the `LLM_CLIENT` token (mirrors the
 * `CategorizationService` + `IntentService` wiring from issues 11 / 14).
 *
 * Calls `llm.chat` with the versioned system prompt + the JSON-fenced
 * user payload. The output is markdown (not structured JSON), so we use
 * `chat` instead of `generateStructured` and return the body verbatim —
 * the controller layer is responsible for the LlmInteraction audit row
 * via `LlmAuditInterceptor`, exactly as `CategorizeService` does.
 */
export class StandupService {
  readonly promptVersion = STANDUP_REPORT_PROMPT_VERSION;

  constructor(private readonly llm: LlmClient) {}

  async generate(input: StandupGenerationInput): Promise<string> {
    const result = await this.llm.chat({
      system: STANDUP_REPORT_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: buildStandupUserMessage(input),
        },
      ],
    });
    return result.content;
  }
}
