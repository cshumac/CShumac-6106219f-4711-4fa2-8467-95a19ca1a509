import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskDto,
} from './task.types';

/**
 * Allowed `intent` values from `POST /chat/intent`. `query` is the catch-all
 * for "no draft, fall through to the regular RAG chat path."
 */
export type ChatIntent =
  | 'create_task'
  | 'update_task'
  | 'delete_task'
  | 'query';

export const CHAT_INTENTS: readonly ChatIntent[] = [
  'create_task',
  'update_task',
  'delete_task',
  'query',
] as const;

/**
 * Hard caps on draft tag count and per-tag length. Mirror the
 * categorization caps so the chat-driven create path cannot smuggle a
 * runaway tag list past the smart-categorization boundary.
 */
export const MAX_CHAT_DRAFT_TAGS = 6;
export const MAX_CHAT_DRAFT_TAG_LENGTH = 32;
/** Cap on the model-emitted `category` string — keeps the draft card bounded. */
export const MAX_CHAT_DRAFT_CATEGORY_LENGTH = 64;
/** Bound on the chat-draft title — same as `Task.title`'s realistic ceiling. */
export const MAX_CHAT_DRAFT_TITLE_LENGTH = 200;

/**
 * Server-validated shape of a chat-extracted task draft. The dashboard
 * round-trips this verbatim from `POST /chat/intent` to
 * `POST /chat/confirm-create` — the server treats it as opaque on the
 * /intent path and re-validates it (this DTO) on the /confirm-create path
 * before the create happens. orgId/createdById are NEVER on the wire — they
 * come from the JWT (body-injection defense, mirrors `CreateTaskDto`).
 *
 * Lowercase `priority` + numeric `estimatedEffort` so this value can be
 * passed straight into `TaskService.create` without a UI-side conversion.
 * The smart-categorization `CategorizationSuggestion` shape (capitalized
 * priority + T-shirt effort) is a separate, user-facing-only contract.
 */
export class ChatTaskDraft {
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CHAT_DRAFT_TITLE_LENGTH)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TASK_DESCRIPTION_LENGTH)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CHAT_DRAFT_CATEGORY_LENGTH)
  category?: string | null;

  @IsOptional()
  @IsIn(TASK_PRIORITIES as readonly string[])
  priority?: TaskPriority | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CHAT_DRAFT_TAGS)
  @IsString({ each: true })
  @MaxLength(MAX_CHAT_DRAFT_TAG_LENGTH, { each: true })
  tags?: string[];

  @IsOptional()
  @IsNumber()
  @IsInt()
  @Min(0)
  estimatedEffort?: number | null;
}

export const CHAT_TASK_UPDATE_FIELDS = [
  'title',
  'description',
  'category',
  'priority',
  'tags',
  'estimatedEffort',
  'status',
  'assigneeId',
] as const;

type ChatTaskUpdateField = (typeof CHAT_TASK_UPDATE_FIELDS)[number];

/**
 * Class-validator constraint for `UpdateTaskDto`-shaped chat updates.
 * `UpdateTaskDto` deliberately marks every field optional, so the chat
 * boundary adds the "at least one concrete update key" invariant.
 */
@ValidatorConstraint({
  name: 'hasAtLeastOneChatTaskUpdateField',
  async: false,
})
class HasAtLeastOneChatTaskUpdateFieldConstraint
  implements ValidatorConstraintInterface
{
  validate(_value: unknown, args: ValidationArguments): boolean {
    const object = args.object as Partial<Record<ChatTaskUpdateField, unknown>>;
    return CHAT_TASK_UPDATE_FIELDS.some((field) =>
      Object.prototype.hasOwnProperty.call(object, field) &&
      object[field] !== undefined
    );
  }

  defaultMessage(): string {
    return 'changes must include at least one allowed task update field';
  }
}

/**
 * Server-validated `changes` payload for a chat-extracted task update.
 * Inherits `UpdateTaskDto` field validation and adds the chat-specific
 * invariant that at least one allowed update field must be present.
 */
export class ChatTaskUpdateChanges implements UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TASK_DESCRIPTION_LENGTH)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CHAT_DRAFT_CATEGORY_LENGTH)
  category?: string | null;

  @IsOptional()
  @IsIn(TASK_PRIORITIES as readonly string[])
  priority?: TaskPriority | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CHAT_DRAFT_TAGS)
  @IsString({ each: true })
  @MaxLength(MAX_CHAT_DRAFT_TAG_LENGTH, { each: true })
  tags?: string[];

  @IsOptional()
  @IsNumber()
  @IsInt()
  @Min(0)
  estimatedEffort?: number | null;

  @IsOptional()
  @IsIn(TASK_STATUSES as readonly string[])
  status?: TaskStatus;

  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @Validate(HasAtLeastOneChatTaskUpdateFieldConstraint)
  private readonly _atLeastOneUpdateField?: never;
}

/**
 * Draft shape emitted for `intent=update_task`. A concrete task id is
 * required; if the classifier cannot extract one, it must classify as
 * `query` instead of producing an update draft.
 */
export class ChatTaskUpdateDraft {
  @IsString()
  @MinLength(1)
  taskId!: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ChatTaskUpdateChanges)
  changes!: ChatTaskUpdateChanges;
}

/**
 * Draft shape emitted for `intent=delete_task`. A concrete task id is
 * required; without one the message is only a `query`.
 */
export class ChatTaskDeleteDraft {
  @IsString()
  @MinLength(1)
  taskId!: string;
}

/**
 * `POST /chat/intent` request body. Same 2000-char public boundary as
 * `ChatAskRequest.message` so /chat/intent and /chat/ask see the same
 * input envelope at the validator layer; issue 10's 8KB sanitizer floor
 * applies as defense-in-depth at the controller boundary.
 */
export class ChatIntentRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message!: string;
}

/**
 * `POST /chat/intent` response. CRUD intents carry a `draft`; the `query`
 * intent surfaces no payload because the dashboard falls through to
 * `POST /chat/ask`.
 */
export type ChatIntentResponse =
  | { intent: 'create_task'; draft: ChatTaskDraft }
  | { intent: 'update_task'; draft: ChatTaskUpdateDraft }
  | { intent: 'delete_task'; draft: ChatTaskDeleteDraft }
  | { intent: 'query' };

/**
 * `POST /chat/confirm-create` request body. The server is the source of
 * truth for confirmation: a forged client that omits `confirmation` (or
 * sends `false`) MUST fail with 400 `{error: 'confirmation_required'}`,
 * NOT silently default. This is the security boundary called out in the
 * issue's "RBAC / Security Considerations" section.
 *
 * `draft` is re-validated (nested) here even though the dashboard
 * received it from the server moments earlier — a tampered client could
 * always hand-edit the body before posting, so the server cannot trust
 * the structure on the second hop any more than on the first.
 */
export class ConfirmCreateTaskRequest {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ChatTaskDraft)
  draft!: ChatTaskDraft;

  @IsBoolean()
  confirmation!: boolean;
}

export class ConfirmUpdateTaskRequest {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ChatTaskUpdateDraft)
  draft!: ChatTaskUpdateDraft;

  @IsBoolean()
  confirmation!: boolean;
}

export class ConfirmDeleteTaskRequest {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ChatTaskDeleteDraft)
  draft!: ChatTaskDeleteDraft;

  @IsBoolean()
  confirmation!: boolean;
}
