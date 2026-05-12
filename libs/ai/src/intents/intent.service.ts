import {
  MAX_CHAT_DRAFT_CATEGORY_LENGTH,
  MAX_CHAT_DRAFT_TAGS,
  MAX_CHAT_DRAFT_TAG_LENGTH,
  MAX_CHAT_DRAFT_TITLE_LENGTH,
  MAX_TASK_DESCRIPTION_LENGTH,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type ChatIntentResponse,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskDto,
} from '@turbo-vets-init/data';
import { z } from 'zod';
import type { LlmClient } from '../llm/llm-client';
import {
  CREATE_TASK_INTENT_PROMPT_VERSION,
  CREATE_TASK_INTENT_SCHEMA_NAME,
  CREATE_TASK_INTENT_SYSTEM_PROMPT,
  buildCreateTaskIntentUserMessage,
} from '../prompts/create-task-intent.prompt';

/**
 * Zod schema mirroring `ChatIntentResponse` from libs/data. Single source
 * of validation: the LLM client's `generateStructured` parses against
 * this schema, so a malformed response (issue 10 adversarial scenario 6)
 * bubbles up as a `ZodError` to the controller - translated to 502
 * `{error:'llm_invalid_response'}` exactly like /categorize does.
 *
 * Bounds + enums mirror the libs/data caps so the contract stays single-
 * sourced. A future product change to the priority space is a one-line
 * change in `libs/data`'s `TASK_PRIORITIES` that this schema picks up
 * via the spread tuple.
 */
/**
 * `nullable()` (rather than `nullish()`) on every optional draft field so
 * `z.toJSONSchema` lowers each one as `{ "anyOf": [{type:T}, {type:"null"}] }`
 * AND keeps the field in `required`. OpenAI structured-output strict mode
 * mandates every property be in `required` — a missing-from-required field
 * rejects the schema with `400 BadRequestError: response_format … missing
 * required property`. The model still gets to indicate "no value" by
 * emitting `null`; the projection in `IntentService.classify` collapses
 * `null` to the runtime contract on `ChatIntentResponse`.
 */
const ChatTaskDraftSchema = z
  .object({
    title: z.string().min(1).max(MAX_CHAT_DRAFT_TITLE_LENGTH),
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH).nullable(),
    category: z.string().max(MAX_CHAT_DRAFT_CATEGORY_LENGTH).nullable(),
    priority: z
      .enum([...TASK_PRIORITIES] as ['low', 'medium', 'high'])
      .nullable(),
    tags: z
      .array(z.string().min(1).max(MAX_CHAT_DRAFT_TAG_LENGTH))
      .max(MAX_CHAT_DRAFT_TAGS)
      .nullable(),
    estimatedEffort: z.number().int().min(0).nullable(),
  })
  .strict();

const ChatTaskUpdateChangesWireSchema = z
  .object({
    title: z.string().min(1).max(MAX_CHAT_DRAFT_TITLE_LENGTH).nullable(),
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH).nullable(),
    category: z.string().max(MAX_CHAT_DRAFT_CATEGORY_LENGTH).nullable(),
    priority: z
      .enum([...TASK_PRIORITIES] as ['low', 'medium', 'high'])
      .nullable(),
    tags: z
      .array(z.string().min(1).max(MAX_CHAT_DRAFT_TAG_LENGTH))
      .max(MAX_CHAT_DRAFT_TAGS)
      .nullable(),
    estimatedEffort: z.number().int().min(0).nullable(),
    status: z
      .enum([...TASK_STATUSES] as ['todo', 'in_progress', 'done'])
      .nullable(),
    assigneeId: z.string().min(1).nullable(),
  })
  .strict()
  .superRefine((changes, ctx) => {
    const hasChange = Object.values(changes).some((value) => value !== null);
    if (!hasChange) {
      ctx.addIssue({
        code: 'custom',
        message: 'update_task changes must include at least one field',
      });
    }
  });

const ChatTaskUpdateDraftSchema = z
  .object({
    taskId: z.string().min(1),
    changes: ChatTaskUpdateChangesWireSchema,
  })
  .strict();

const ChatTaskDeleteDraftSchema = z
  .object({
    taskId: z.string().min(1),
  })
  .strict();

const ChatIntentDraftSchema = z.union([
  ChatTaskDraftSchema,
  ChatTaskUpdateDraftSchema,
  ChatTaskDeleteDraftSchema,
]);

/**
 * Flat object schema — `intent` is an enum and `draft` is universally
 * `nullable()`. We can't use `z.discriminatedUnion('intent', [...])` here
 * because OpenAI's structured-output strict mode (`response_format: {
 * type: 'json_schema', strict: true }`) requires the root JSON Schema to
 * be `{ "type": "object" }`. A discriminated union lowers via
 * `z.toJSONSchema` to `oneOf`/`anyOf` at the root, which the API rejects
 * with `400 BadRequestError: Invalid schema for response_format
 * 'CreateTaskIntent': schema must be a JSON Schema of 'type: "object"',
 * got 'type: "None"'`.
 *
 * The conditional invariants - CRUD intents imply a matching non-null
 * draft, while `query` implies no draft - are enforced at the call site
 * in `IntentService.classify`. A malformed payload there still surfaces
 * as `ZodError`, which the chat controller maps to 502
 * `{error: 'llm_invalid_response'}` exactly like any other schema-mismatch
 * failure (issue 10 adversarial scenario 6).
 */
export const ChatTaskIntentSchema = z
  .object({
    intent: z.enum(['create_task', 'update_task', 'delete_task', 'query']),
    draft: ChatIntentDraftSchema.nullable(),
  })
  .strict();

export const CreateTaskIntentSchema = ChatTaskIntentSchema;

export type ChatTaskIntentOutput = z.infer<typeof ChatTaskIntentSchema>;
export type CreateTaskIntentOutput = ChatTaskIntentOutput;

/**
 * Strict variant used at the call site to enforce the
 * `create_task ⇒ draft !== null` invariant. Re-parsing the LLM output
 * against this schema surfaces a `ZodError` that the chat controller
 * already knows how to map to 502 `llm_invalid_response`, so the bad-
 * payload contract is identical to a real schema mismatch.
 */
const StrictCreateTaskShape = z.object({
  intent: z.literal('create_task'),
  draft: ChatTaskDraftSchema,
});

const StrictUpdateTaskShape = z.object({
  intent: z.literal('update_task'),
  draft: ChatTaskUpdateDraftSchema,
});

const StrictDeleteTaskShape = z.object({
  intent: z.literal('delete_task'),
  draft: ChatTaskDeleteDraftSchema,
});

/**
 * Plain class (not `@Injectable`) — `libs/ai` stays Nest-agnostic per
 * `docs/MODULE_BOUNDARIES.md`. apps/api wires this via a factory provider
 * in `ChatModule` and injects the `LLM_CLIENT` token (mirrors the
 * `CategorizationService` wiring from issue 11).
 *
 * Calls `llm.generateStructured` with the versioned system prompt + the
 * JSON-stringified user payload. The LLM client's structured-output path
 * already validates against the Zod schema, so a malformed response
 * surfaces as `ZodError` — the controller catches that and returns 502.
 */
export class IntentService {
  readonly promptVersion = CREATE_TASK_INTENT_PROMPT_VERSION;
  readonly schemaName = CREATE_TASK_INTENT_SCHEMA_NAME;

  constructor(private readonly llm: LlmClient) {}

  /**
   * Classify a single user message into a conversational CRUD intent or
   * `query` (no draft). Throws `ZodError` if the LLM returns a malformed
   * structured payload (issue 10 adversarial scenario 6). Callers should
   * treat that as a 502, not 500 - the request is well-formed, the model
   * misbehaved.
   */
  async classify(message: string): Promise<ChatIntentResponse> {
    const result =
      await this.llm.generateStructured<ChatTaskIntentOutput>({
        system: CREATE_TASK_INTENT_SYSTEM_PROMPT,
        user: buildCreateTaskIntentUserMessage({ message }),
        schema: ChatTaskIntentSchema,
        schemaName: this.schemaName,
      });

    // Wire shape from the model is `{intent, draft}` with `draft` always
    // present (strict mode). For `query` we drop the `draft` key on the
    // projection so the public `ChatIntentResponse` stays a clean union
    // discriminated on `intent` only — dashboard consumers never see
    // `draft: null` on the query branch.
    if (result.intent === 'query') return { intent: 'query' };

    if (result.intent === 'create_task') {
      // Enforce the conditional invariant the flat schema can't express:
      // `create_task` requires `draft !== null`. Re-parse with the strict
      // shape so a missing draft surfaces as a `ZodError` the chat
      // controller maps to 502 `llm_invalid_response` (matches issue 10
      // adversarial scenario 6).
      const strict = StrictCreateTaskShape.parse(result);
      const draftIn = strict.draft;
      return {
        intent: 'create_task',
        draft: {
          title: draftIn.title,
          description: draftIn.description ?? null,
          category: draftIn.category ?? null,
          priority: (draftIn.priority ?? null) as TaskPriority | null,
          tags: draftIn.tags ?? [],
          estimatedEffort: draftIn.estimatedEffort ?? null,
        },
      };
    }

    if (result.intent === 'update_task') {
      const strict = StrictUpdateTaskShape.parse(result);
      return {
        intent: 'update_task',
        draft: {
          taskId: strict.draft.taskId,
          changes: projectUpdateChanges(strict.draft.changes),
        },
      };
    }

    const strict = StrictDeleteTaskShape.parse(result);
    return {
      intent: 'delete_task',
      draft: { taskId: strict.draft.taskId },
    };
  }
}

type ChatTaskUpdateChangesWire = z.infer<typeof ChatTaskUpdateChangesWireSchema>;

function projectUpdateChanges(
  changes: ChatTaskUpdateChangesWire,
): UpdateTaskDto {
  const dto: Record<string, unknown> = {};
  if (changes.title !== null) dto['title'] = changes.title;
  if (changes.description !== null) dto['description'] = changes.description;
  if (changes.category !== null) dto['category'] = changes.category;
  if (changes.priority !== null)
    dto['priority'] = changes.priority as TaskPriority;
  if (changes.tags !== null) dto['tags'] = changes.tags;
  if (changes.estimatedEffort !== null)
    dto['estimatedEffort'] = changes.estimatedEffort;
  if (changes.status !== null) dto['status'] = changes.status as TaskStatus;
  if (changes.assigneeId !== null) dto['assigneeId'] = changes.assigneeId;
  return dto as UpdateTaskDto;
}
