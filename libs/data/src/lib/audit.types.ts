import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

const toIntOrUndefined = ({ value }: { value: unknown }): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isNaN(n) ? (value as never) : n;
};

/**
 * Canonical audit actions captured by the AuditLog row.
 *
 * Sources:
 * - Issue 01 / `AuthService.login` — `login_succeeded`, `login_failed`
 * - Issue 02 / `RolesGuard` + Issue 03 / `TaskService.requireScopeAccess` — `scope_check_denied`
 * - Issue 03 / `TaskService` — `task_created`, `task_updated`, `task_deleted`
 * - Issue 07 / `ChatService.ask` — `chat_asked` (one row per completed RAG chat turn)
 * - Issue 10 / `LlmAuditInterceptor` — `llm_canary_flagged`
 * - Issue 11 / `CategorizeService.suggest` — `task_categorize_suggested`
 *   (one row per Smart-Categorization round-trip; carries
 *   {promptVersion, schemaName, latencyMs} for the acceptance-rate
 *   metric and stamps the prompt version alongside the model name.)
 * - Issue 14 / `ChatService.classifyIntent` + `ChatService.confirmCreate` —
 *   `chat_intent_classified` (one row per /chat/intent call) and
 *   `task_created_via_chat` (one row per /chat/confirm-create that
 *   completes the create — fired alongside `task_created` so the chat-
 *   originated subset is queryable for the Module-1 eval criterion
 *   without a body-bytes join.)
 */
export type AuditAction =
  | 'login_succeeded'
  | 'login_failed'
  | 'task_created'
  | 'task_updated'
  | 'task_deleted'
  | 'scope_check_denied'
  | 'chat_asked'
  | 'llm_canary_flagged'
  | 'task_categorize_suggested'
  | 'chat_intent_classified'
  | 'task_created_via_chat';

export const AUDIT_ACTIONS: readonly AuditAction[] = [
  'login_succeeded',
  'login_failed',
  'task_created',
  'task_updated',
  'task_deleted',
  'scope_check_denied',
  'chat_asked',
  'llm_canary_flagged',
  'task_categorize_suggested',
  'chat_intent_classified',
  'task_created_via_chat',
] as const;

export function isAuditAction(value: unknown): value is AuditAction {
  return (
    typeof value === 'string' &&
    (AUDIT_ACTIONS as readonly string[]).includes(value)
  );
}

/**
 * Persisted shape of one row in the AuditLog table.
 *
 * Append-only — never mutated after insert. `actorId`, `resourceType`, and
 * `resourceId` are nullable because not every event has all three (a failed
 * login for an unknown email has no actor; login events have no resource).
 */
export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  action: AuditAction;
  resourceType: string | null;
  resourceId: string | null;
  details: Record<string, unknown> | null;
  createdAt: Date;
}

/**
 * Querystring DTO for `GET /audit-log`. Bound via the global
 * `ValidationPipe({whitelist: true, transform: true})` set in `main.ts`,
 * so unknown keys are stripped and `limit`/`offset` are coerced from string
 * to number via `@Type(() => Number)`.
 */
export class AuditLogQuery {
  @IsOptional()
  @IsString()
  actorId?: string;

  @IsOptional()
  @IsIn(AUDIT_ACTIONS as readonly string[])
  action?: AuditAction;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @Transform(toIntOrUndefined)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Transform(toIntOrUndefined)
  @IsInt()
  @Min(0)
  offset?: number;
}

export interface AuditLogPage {
  rows: AuditLogRecord[];
  total: number;
  limit: number;
  offset: number;
}
