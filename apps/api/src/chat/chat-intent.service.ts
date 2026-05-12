import { Inject, Injectable } from '@nestjs/common';
import {
  IntentService,
  type LlmAuditInterceptor,
} from '@turbo-vets-init/ai';
import {
  AUDIT_LOGGER,
  type AuditLogger,
} from '@turbo-vets-init/auth';
import {
  CHAT_TASK_UPDATE_FIELDS,
  type AuthenticatedUser,
  type ChatTaskDeleteDraft,
  type ChatIntentResponse,
  type ChatTaskDraft,
  type ChatTaskUpdateDraft,
  type UpdateTaskDto,
  type CreateTaskDto,
  type Task as TaskRow,
} from '@turbo-vets-init/data';
import { LLM_AUDIT_INTERCEPTOR } from '../llm/llm.module';
import { TaskService } from '../tasks/task.service';

/**
 * Apps/api wrapper around `libs/ai` `IntentService` + `apps/api`
 * `TaskService`. Owns the chat-driven task write flow on the server side:
 *
 *   1. `classify(user, message)` — runs the task intent classifier
 *      under `LlmAuditInterceptor.guard` so canary leaks are detected and
 *      `chat_intent_classified` audit rows are emitted with promptVersion +
 *      schemaName + intent. A canary-flagged classification collapses to
 *      `query` so the dashboard never surfaces a poisoned draft card.
 *
 *   2. `confirmCreate(user, draft)` — hands the draft to `TaskService.create`
 *      (which already runs orgId / createdById injection from the JWT, the
 *      audit `task_created` row, and the embedding index update) and emits
 *      a separate `task_created_via_chat` audit row so the chat-originated
 *      subset is queryable for the Module-1 eval criterion without a body-
 *      bytes join.
 *
 * The `confirmation === true` truthiness check is the controller's
 * responsibility — it has to surface the canonical 400
 * `{error: 'confirmation_required'}` body before any LLM/DB work. By the
 * time we reach a confirm method the controller has already filtered out
 * the cancel path.
 */
@Injectable()
export class ChatIntentService {
  constructor(
    private readonly intent: IntentService,
    private readonly tasks: TaskService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
    @Inject(LLM_AUDIT_INTERCEPTOR)
    private readonly llmAudit: LlmAuditInterceptor,
  ) {}

  async classify(
    user: AuthenticatedUser,
    message: string,
  ): Promise<ChatIntentResponse> {
    const startedAt = new Date();
    const requestSummary = `message=${truncate(message, 200)}`;

    let result: ChatIntentResponse;
    try {
      result = await this.intent.classify(message);
    } catch (err) {
      try {
        await this.audit.log({
          action: 'chat_intent_classified',
          userId: user.userId,
          email: user.email,
          details: {
            status: 'failed',
            orgId: user.orgId,
            promptVersion: this.intent.promptVersion,
            schemaName: this.intent.schemaName,
            reason: err instanceof Error ? err.name : 'unknown',
          },
        });
      } catch {
        // intentionally swallowed — surfacing the audit error would mask
        // the original LLM/schema error the controller needs to map.
      }
      throw err;
    }

    // Funnel through LlmAuditInterceptor.guard for canary detection +
    // LlmInteraction row persistence. The structured JSON body is what
    // we feed to the detector — a leaked canary inside `draft.title` /
    // `draft.tags` is still a substring of the JSON-stringified result.
    const stringified = JSON.stringify(result);
    const auditOut = await this.llmAudit.guard({
      user: { userId: user.userId, email: user.email },
      route: 'POST /chat/intent',
      requestSummary,
      rawResponse: stringified,
      startedAt,
    });

    // Defense-in-depth: if canary leaked into the structured payload,
    // collapse to `query` so the dashboard never renders a poisoned
    // draft card. The audit + LlmInteraction rows already capture the
    // event for forensics.
    const safeResult: ChatIntentResponse = auditOut.canaryFlagged
      ? { intent: 'query' }
      : result;

    try {
      await this.audit.log({
        action: 'chat_intent_classified',
        userId: user.userId,
        email: user.email,
        details: {
          status: 'completed',
          orgId: user.orgId,
          promptVersion: this.intent.promptVersion,
          schemaName: this.intent.schemaName,
          intent: safeResult.intent,
          latencyMs: auditOut.latencyMs,
          canaryFlagged: auditOut.canaryFlagged,
        },
      });
    } catch {
      // intentionally swallowed — best-effort.
    }

    return safeResult;
  }

  async confirmCreate(
    user: AuthenticatedUser,
    draft: ChatTaskDraft,
  ): Promise<TaskRow> {
    const dto = mapDraftToCreateDto(draft);
    const task = await this.tasks.create(user, dto);

    try {
      await this.audit.log({
        action: 'task_created_via_chat',
        userId: user.userId,
        email: user.email,
        details: {
          status: 'completed',
          orgId: task.orgId,
          taskId: task.id,
          promptVersion: this.intent.promptVersion,
          schemaName: this.intent.schemaName,
          // Track which draft fields the model populated (for the
          // Module-1 acceptance-rate metric). We never include the
          // values themselves so the audit row stays a forensic
          // minimum, not a body-bytes mirror.
          draftFields: draftPopulatedFields(draft),
        },
      });
    } catch {
      // intentionally swallowed — best-effort. The standard
      // `task_created` row from TaskService.create already establishes
      // a durable forensic trail for the write itself.
    }

    return task;
  }

  async confirmUpdate(
    user: AuthenticatedUser,
    draft: ChatTaskUpdateDraft,
  ): Promise<TaskRow> {
    return this.tasks.update(
      user,
      draft.taskId,
      mapChangesToUpdateDto(draft.changes),
    );
  }

  async confirmDelete(
    user: AuthenticatedUser,
    draft: ChatTaskDeleteDraft,
  ): Promise<void> {
    await this.tasks.remove(user, draft.taskId);
  }
}

/**
 * Map a `ChatTaskDraft` to the shape `TaskService.create` expects. Strips
 * any server-owned fields a tampered client might smuggle (`orgId`,
 * `createdById`) and drops null-ish optionals so `TaskService` applies
 * its own defaults the same way a regular POST /tasks does.
 */
function mapDraftToCreateDto(draft: ChatTaskDraft): CreateTaskDto {
  const dto: Record<string, unknown> = { title: draft.title };
  if (typeof draft.description === 'string' && draft.description.length > 0) {
    dto['description'] = draft.description;
  }
  if (typeof draft.category === 'string' && draft.category.length > 0) {
    dto['category'] = draft.category;
  }
  if (
    draft.priority === 'low' ||
    draft.priority === 'medium' ||
    draft.priority === 'high'
  ) {
    dto['priority'] = draft.priority;
  }
  if (Array.isArray(draft.tags) && draft.tags.length > 0) {
    dto['tags'] = [...draft.tags];
  }
  if (
    typeof draft.estimatedEffort === 'number' &&
    Number.isFinite(draft.estimatedEffort) &&
    draft.estimatedEffort >= 0
  ) {
    dto['estimatedEffort'] = draft.estimatedEffort;
  }
  return dto as unknown as CreateTaskDto;
}

function draftPopulatedFields(draft: ChatTaskDraft): string[] {
  const fields: string[] = [];
  if (draft.title) fields.push('title');
  if (draft.description) fields.push('description');
  if (draft.category) fields.push('category');
  if (draft.priority) fields.push('priority');
  if (Array.isArray(draft.tags) && draft.tags.length > 0) fields.push('tags');
  if (typeof draft.estimatedEffort === 'number')
    fields.push('estimatedEffort');
  return fields;
}

/**
 * Map chat update changes to the exact `UpdateTaskDto` surface. This strips
 * server-owned or accidental keys while preserving explicit nulls for fields
 * that `UpdateTaskDto` allows clients to clear.
 */
function mapChangesToUpdateDto(changes: UpdateTaskDto): UpdateTaskDto {
  const source = changes as Record<string, unknown>;
  const dto: Record<string, unknown> = {};
  for (const field of CHAT_TASK_UPDATE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      dto[field] = source[field];
    }
  }
  return dto as UpdateTaskDto;
}

function truncate(s: string, n: number): string {
  if (typeof s !== 'string') return '';
  return s.length <= n ? s : s.slice(0, n) + '…';
}
