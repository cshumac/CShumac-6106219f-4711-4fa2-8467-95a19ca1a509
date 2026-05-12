import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export type ChatMessageRole = 'user' | 'assistant';

export const CHAT_MESSAGE_ROLES: readonly ChatMessageRole[] = [
  'user',
  'assistant',
] as const;

export function isChatMessageRole(value: unknown): value is ChatMessageRole {
  return (
    typeof value === 'string' &&
    (CHAT_MESSAGE_ROLES as readonly string[]).includes(value)
  );
}

/**
 * Citation surfaced in `/chat/ask`. Only `{taskId, title, snippet}` cross
 * the boundary — never any foreign-org metadata, even if a bug let one
 * through the vector store.
 */
export interface TaskRef {
  taskId: string;
  title: string;
  snippet: string;
  /** Cosine similarity from the RAG retrieval pass, when available. */
  similarity?: number;
}

/**
 * Persisted shape of one row in `chat_messages`. One row per user turn,
 * one row per assistant turn. `sources` is non-null only on assistant rows.
 *
 * `orgId` captures the user's effective org at write time so history
 * reads can be filtered by `userId AND orgId IN effectiveOrgIds(...)` —
 * a user reassigned across orgs cannot read prior-org chat content.
 */
export interface ChatMessage {
  id: string;
  userId: string;
  orgId: string;
  role: ChatMessageRole;
  content: string;
  sources: TaskRef[] | null;
  createdAt: Date;
}

const HISTORY_LIMIT_MIN = 1;
const HISTORY_LIMIT_MAX = 100;

/**
 * Parse + clamp the chat-history `limit` querystring to `[1, 100]`.
 *
 *  - missing / empty               → undefined (server defaults to 20)
 *  - non-numeric or non-integer    → returned verbatim so `@IsInt` 400s
 *  - integer below the floor       → clamped UP to 1
 *  - integer above the ceiling     → clamped DOWN to 100
 *  - integer in range              → passed through
 *
 * REQ-AI-ENDPOINT-002 wants clamping, not 4xx, for out-of-range integers.
 */
const toClampedHistoryLimit = ({
  value,
}: {
  value: unknown;
}): number | undefined | unknown => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (Number.isNaN(n) || !Number.isInteger(n)) return value;
  if (n < HISTORY_LIMIT_MIN) return HISTORY_LIMIT_MIN;
  if (n > HISTORY_LIMIT_MAX) return HISTORY_LIMIT_MAX;
  return n;
};

/**
 * One prior turn carried by the dashboard for last-5 multi-turn memory
 * (REQ-AI-FE-005). Validated alongside `ChatAskRequest` so an attacker
 * cannot smuggle a 100KB content blob or an unrecognized role through
 * the `?stream=1` path.
 */
export class ChatAskHistoryTurn {
  @IsString()
  @IsIn(['user', 'assistant'] as const)
  role!: ChatMessageRole;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string;
}

/**
 * Maximum number of history turns the controller will accept on a single
 * `POST /chat/ask`. Five user+assistant pairs = 10 turns, matching the
 * `REQ-AI-FE-005` "last 5 exchanges" contract.
 */
export const CHAT_HISTORY_TURNS_MAX = 10;

/**
 * `POST /chat/ask` request body. The 2000-char cap is the public boundary
 * that issue 10's input sanitizer extends with injection-pattern checks.
 *
 * `history` is the optional last-5 multi-turn memory the dashboard
 * forwards. The agent sanitizes each entry before placing it in the
 * prompt, so the validator here is structural only (length + role).
 */
export class ChatAskRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CHAT_HISTORY_TURNS_MAX)
  @ValidateNested({ each: true })
  @Type(() => ChatAskHistoryTurn)
  history?: ChatAskHistoryTurn[];
}

export interface ChatAskResponse {
  answer: string;
  sources: TaskRef[];
}

/**
 * Querystring DTO for `GET /chat/history`. `limit` defaults to 20 and
 * clamps to [1, 100] per REQ-AI-ENDPOINT-002. `before` is an opaque
 * cursor produced by the server's previous `nextCursor` response field —
 * consumers MUST treat it as a black-box string. Today it carries
 * `{createdAt, id}` so pagination is stable across timestamp ties.
 */
export class ChatHistoryQuery {
  @IsOptional()
  @Transform(toClampedHistoryLimit)
  @IsInt()
  limit?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  before?: string;
}

export interface ChatHistoryPage {
  rows: ChatMessage[];
  nextCursor: string | null;
  limit: number;
}
