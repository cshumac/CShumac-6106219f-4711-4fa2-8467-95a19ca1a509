import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type LlmAuditInterceptor,
  StandupService,
  type StandupTaskSummary,
} from '@turbo-vets-init/ai';
import {
  AUDIT_LOGGER,
  type AuditLogger,
  getEffectiveOrgIds,
} from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  StandupReport,
} from '@turbo-vets-init/data';
import { In, type FindOptionsWhere, Repository } from 'typeorm';
import { LLM_AUDIT_INTERCEPTOR } from '../llm/llm.module';
import { OrgLookupService } from '../orgs/org-lookup.service';
import { Task } from '../tasks/task.entity';

/** Last-N hours that count as "in-window" activity for the report. */
const STANDUP_WINDOW_HOURS = 24;
/** Anything older than this in `in_progress` is considered stale even without a `blocked` tag. */
const STALE_THRESHOLD_DAYS = 14;

/**
 * Apps/api wrapper around `libs/ai` `StandupService` (issue 13 — stretch
 * advanced feature C). Mirrors the discipline established by
 * `CategorizeService` and `ChatService`:
 *
 *   1. RBAC scope filter applied BEFORE the LLM call. Owner sees parent
 *      + child orgs; Admin sees own org only (no parent inheritance);
 *      Viewer sees only same-org tasks assigned to them. Same shape as
 *      `TaskService.list`.
 *
 *   2. Tasks are bucketed server-side into the three required AC sections
 *      (`completed`, `started_or_updated`, `blocked_or_stale`). The model
 *      only assembles prose from a fixed scaffold — never decides which
 *      bucket a task belongs in.
 *
 *   3. Only task titles + statuses + updatedAt timestamps are sent to the
 *      LLM. Assignee user-IDs / emails are never included in the prompt
 *      (RBAC / Security Considerations §3 in the issue).
 *
 *   4. `LlmAuditInterceptor.guard` records one `LlmInteraction` row per
 *      call. A canary leak is detected + swapped at that boundary just
 *      like /chat and /categorize.
 */
@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    private readonly orgLookup: OrgLookupService,
    private readonly standup: StandupService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
    @Inject(LLM_AUDIT_INTERCEPTOR)
    private readonly llmAudit: LlmAuditInterceptor,
  ) {}

  async generate(user: AuthenticatedUser): Promise<StandupReport> {
    const generatedAt = new Date();
    const generatedAtIso = generatedAt.toISOString();

    const tasks = await this.fetchScopedTasks(user);
    const summaries = bucketTasks(tasks, generatedAt);
    const startedAt = generatedAt;

    const requestSummary = `promptVersion=${this.standup.promptVersion};orgId=${user.orgId};role=${user.role};taskCount=${summaries.length}`;

    const markdown = await this.standup.generate({
      tasks: summaries,
      generatedAt: generatedAtIso,
    });

    // Funnel through the LlmAuditInterceptor so a canary leak in the
    // markdown (a misbehaving real-mode model emitting the canary token)
    // is detected, swapped, and audited exactly like /chat does.
    const auditResult = await this.llmAudit.guard({
      user: { userId: user.userId, email: user.email },
      route: 'GET /reports/standup',
      requestSummary,
      rawResponse: markdown,
      startedAt,
    });

    return {
      markdown: auditResult.canaryFlagged ? auditResult.safeResponse : markdown,
      generatedAt: generatedAtIso,
    };
  }

  private async fetchScopedTasks(user: AuthenticatedUser): Promise<Task[]> {
    if (user.role === 'Viewer') {
      const where: FindOptionsWhere<Task> = {
        assigneeId: user.userId,
        orgId: user.orgId,
      };
      return this.tasks.find({ where });
    }
    const orgIds = await getEffectiveOrgIds(user, this.orgLookup);
    return this.tasks.find({ where: { orgId: In(orgIds) } });
  }
}

/**
 * Server-side bucketing of tasks into the three AC-required sections. The
 * model never gets to decide which bucket a task belongs to — this keeps
 * RBAC + activity-window enforcement on the boundary the test suite can
 * easily assert against.
 *
 * Precedence (a task is bucketed at most once):
 *   1. blocked_or_stale — `in_progress` AND (tag includes 'blocked' OR
 *      updatedAt older than the stale threshold). Surfaces ahead of
 *      "started or updated" so a still-active blocker isn't double-
 *      counted in both sections.
 *   2. completed — `done` AND updatedAt within the 24h window.
 *   3. started_or_updated — anything else with updatedAt within the 24h
 *      window (in_progress without blocker, todo with recent activity).
 *
 * Tasks that fit none of the above (e.g., long-completed work, todo
 * items untouched for weeks) are excluded — the report stays focused.
 */
export function bucketTasks(
  rows: readonly Task[],
  now: Date,
): StandupTaskSummary[] {
  const windowStart = new Date(
    now.getTime() - STANDUP_WINDOW_HOURS * 60 * 60 * 1000,
  );
  const staleThreshold = new Date(
    now.getTime() - STALE_THRESHOLD_DAYS * 24 * 60 * 60 * 1000,
  );

  const summaries: StandupTaskSummary[] = [];
  for (const t of rows) {
    const updated = t.updatedAt instanceof Date ? t.updatedAt : new Date(t.updatedAt);
    const inWindow = updated >= windowStart;
    const tags = Array.isArray(t.tags) ? t.tags : [];
    const isInProgress = t.status === 'in_progress';
    const isBlocked = isInProgress && tags.includes('blocked');
    const isStale = isInProgress && updated < staleThreshold;

    if (isBlocked || isStale) {
      summaries.push({
        taskId: t.id,
        title: t.title,
        status: t.status,
        updatedAt: updated.toISOString(),
        bucket: 'blocked_or_stale',
      });
      continue;
    }
    if (!inWindow) continue;
    if (t.status === 'done') {
      summaries.push({
        taskId: t.id,
        title: t.title,
        status: t.status,
        updatedAt: updated.toISOString(),
        bucket: 'completed',
      });
      continue;
    }
    summaries.push({
      taskId: t.id,
      title: t.title,
      status: t.status,
      updatedAt: updated.toISOString(),
      bucket: 'started_or_updated',
    });
  }
  return summaries;
}
