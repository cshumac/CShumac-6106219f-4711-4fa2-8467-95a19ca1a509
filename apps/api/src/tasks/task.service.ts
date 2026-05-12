import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  EmbeddingIndexService,
  sanitizeUserMessage,
} from '@turbo-vets-init/ai';
import {
  AUDIT_LOGGER,
  type AuditLogger,
  getEffectiveOrgIds,
} from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  CreateTaskDto,
  TaskSearchResult,
  UpdateTaskDto,
} from '@turbo-vets-init/data';
import {
  type FindOptionsWhere,
  In,
  Repository,
} from 'typeorm';
import { OrgLookupService } from '../orgs/org-lookup.service';
import { User } from '../users/user.entity';
import { Task } from './task.entity';

/**
 * Server-side cap on `/tasks/search?mode=keyword` result rows. The
 * keyword path is a leading-wildcard `LIKE %q%` scan with no index
 * coverage; without a cap, a one-character `q` could force a scan +
 * serialization of every in-scope task (DoS amplifier). Stable
 * ordering (`createdAt DESC, id DESC`) keeps repeated identical
 * queries deterministic. Pagination beyond this cap is explicitly
 * out of scope for issue 09.
 */
export const MAX_KEYWORD_SEARCH_ROWS = 50;

@Injectable()
export class TaskService {
  constructor(
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly orgLookup: OrgLookupService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
    private readonly embeddings: EmbeddingIndexService,
  ) {}

  async create(user: AuthenticatedUser, dto: CreateTaskDto): Promise<Task> {
    // Strip any orgId/createdById smuggled through the body — server owns these.
    const safeDto = stripServerOwnedKeys(dto);
    await this.requireAssigneeInOrg(safeDto.assigneeId, user.orgId);
    const entity = this.tasks.create({
      title: safeDto.title,
      description: safeDto.description ?? null,
      category: safeDto.category ?? null,
      priority: safeDto.priority ?? null,
      tags: safeDto.tags ?? [],
      estimatedEffort: safeDto.estimatedEffort ?? null,
      status: safeDto.status ?? 'todo',
      assigneeId: safeDto.assigneeId ?? null,
      orgId: user.orgId,
      createdById: user.userId,
    });
    const saved = await this.tasks.save(entity);
    await this.audit.log({
      action: 'task_created',
      userId: user.userId,
      email: user.email,
      details: { taskId: saved.id, orgId: saved.orgId },
    });
    await this.embeddings.indexTask(saved, { creatorRole: user.role });
    return saved;
  }

  async list(user: AuthenticatedUser): Promise<Task[]> {
    if (user.role === 'Viewer') {
      return this.tasks.find({
        where: { assigneeId: user.userId, orgId: user.orgId },
      });
    }
    const effectiveOrgIds = await getEffectiveOrgIds(user, this.orgLookup);
    return this.tasks.find({ where: { orgId: In(effectiveOrgIds) } });
  }

  async get(user: AuthenticatedUser, id: string): Promise<Task> {
    const where: FindOptionsWhere<Task> =
      user.role === 'Viewer'
        ? { id, assigneeId: user.userId, orgId: user.orgId }
        : {
            id,
            orgId: In(await getEffectiveOrgIds(user, this.orgLookup)),
          };

    const task = await this.tasks.findOne({ where });
    if (!task) {
      throw new NotFoundException({ error: 'task_not_found' });
    }
    return task;
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateTaskDto,
  ): Promise<Task> {
    const task = await this.tasks.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException({ error: 'task_not_found' });
    }

    await this.requireScopeAccess(user, task, id);

    const safeDto = stripServerOwnedKeys(dto);
    if (Object.prototype.hasOwnProperty.call(safeDto, 'assigneeId')) {
      await this.requireAssigneeInOrg(safeDto.assigneeId, task.orgId);
    }
    Object.assign(task, safeDto);

    const saved = await this.tasks.save(task);
    await this.audit.log({
      action: 'task_updated',
      userId: user.userId,
      email: user.email,
      details: { taskId: saved.id, orgId: saved.orgId },
    });
    await this.embeddings.indexTask(saved, { creatorRole: user.role });
    return saved;
  }

  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const task = await this.tasks.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException({ error: 'task_not_found' });
    }

    await this.requireScopeAccess(user, task, id);

    // Capture id + orgId BEFORE remove(), since some TypeORM drivers clear the entity in place.
    const auditDetails = { taskId: task.id, orgId: task.orgId };
    await this.tasks.remove(task);

    await this.audit.log({
      action: 'task_deleted',
      userId: user.userId,
      email: user.email,
      details: auditDetails,
    });
    await this.embeddings.unindexTask(auditDetails.taskId);
  }

  private async requireScopeAccess(
    user: AuthenticatedUser,
    task: Task,
    id: string,
  ): Promise<void> {
    const effectiveOrgIds = await getEffectiveOrgIds(user, this.orgLookup);
    if (effectiveOrgIds.includes(task.orgId)) return;

    await this.audit.log({
      action: 'scope_check_denied',
      userId: user.userId,
      email: user.email,
      details: {
        resourceType: 'task',
        resourceId: id,
        taskOrgId: task.orgId,
        effectiveOrgIds,
      },
    });
    throw new ForbiddenException({ error: 'forbidden', reason: 'cross_org' });
  }

  private async requireAssigneeInOrg(
    assigneeId: string | null | undefined,
    orgId: string,
  ): Promise<void> {
    if (assigneeId === undefined || assigneeId === null) return;

    const assignee = await this.users.findOne({
      where: { id: assigneeId, orgId },
    });
    if (assignee) return;

    throw new ForbiddenException({
      error: 'forbidden',
      reason: 'assignee_out_of_scope',
    });
  }

  /**
   * Issue 09 — keyword mode for `/tasks/search`. SQL `LIKE` over title +
   * description with RBAC scope:
   *
   *  - Viewer  → assigneeId = userId AND orgId = userOrgId
   *              (per-user assignee scope from the AC + org-anchor as
   *              defense-in-depth; mirrors the semantic path's
   *              hydration filter so a foreign-org task accidentally
   *              assigned to this user cannot leak through keyword
   *              search either)
   *  - Owner   → orgId IN (own org + child orgs)
   *  - Admin   → orgId = own org (no parent inheritance)
   *
   * Note: this matches `list()`'s Viewer scope: assignee plus org anchor.
   * The org constraint keeps a foreign-org task accidentally assigned to
   * this user from leaking through any read path.
   *
   * The user-supplied `q` is sanitized with the same structural-marker
   * neutralizer the chat agent applies (issue 10 widens this) so a
   * literal `[CONTEXT_JSON]` in the search box cannot land verbatim in
   * downstream prompt-ish surfaces. LIKE wildcards (`%`, `_`) are then
   * escaped via a backslash-prefix scheme that we anchor to SQLite by
   * emitting a literal `ESCAPE '\\'` clause — TypeORM's `Like()` operator
   * does NOT add an ESCAPE clause, and SQLite's default LIKE does not
   * recognize `\` as escape, so a `Like()`-only approach silently turns
   * the user's `100%` into "match anything containing `100\`" (zero
   * results). We use QueryBuilder here so the ESCAPE clause survives.
   *
   * Result rows are capped at `MAX_KEYWORD_SEARCH_ROWS` with stable
   * `createdAt DESC, id DESC` ordering so a leading-wildcard `LIKE`
   * scan over a large in-scope set cannot DoS the response, and so
   * repeated identical queries return the same prefix deterministically.
   */
  async searchKeyword(
    user: AuthenticatedUser,
    q: string,
  ): Promise<TaskSearchResult[]> {
    const safeQ = sanitizeUserMessage(q);
    const pattern = `%${escapeLikePattern(safeQ)}%`;

    const qb = this.tasks.createQueryBuilder('t');
    if (user.role === 'Viewer') {
      // Defense-in-depth: the AC's per-user assignee scope is the
      // primary gate, but the semantic path also re-applies the org
      // constraint at hydration. Keyword should match — without it, a
      // foreign-org task accidentally assigned to this user (data
      // repair, legacy import, assignee-not-validated-against-org write
      // path) would surface here. Belt + suspenders are cheap.
      qb.where('t.assigneeId = :userId AND t.orgId = :userOrgId', {
        userId: user.userId,
        userOrgId: user.orgId,
      });
    } else {
      const orgIds = await getEffectiveOrgIds(user, this.orgLookup);
      qb.where('t.orgId IN (:...orgIds)', { orgIds });
    }
    qb.andWhere(
      "(t.title LIKE :pattern ESCAPE '\\' OR t.description LIKE :pattern ESCAPE '\\')",
      { pattern },
    );
    qb.orderBy('t.createdAt', 'DESC')
      .addOrderBy('t.id', 'DESC')
      .take(MAX_KEYWORD_SEARCH_ROWS);

    const rows = await qb.getMany();
    return rows.map((task) => ({
      ...task,
      score: 1,
      mode: 'keyword' as const,
    }));
  }

  /**
   * Issue 09 — semantic mode for `/tasks/search`. Embeds the sanitized
   * query, queries the vector store with the user's effective RBAC
   * scope (same `EmbeddingScope` shape the chat agent uses), and then
   * RE-APPLIES the scope at hydration time. The DB hydration is the
   * actual security boundary: even if the vector store ever leaks a
   * foreign-org or cross-user taskId, the `WHERE orgId IN (…)` (and
   * `assigneeId = userId` for Viewers) clause refuses to surface it.
   */
  async searchSemantic(
    user: AuthenticatedUser,
    q: string,
  ): Promise<TaskSearchResult[]> {
    const safeQ = sanitizeUserMessage(q);

    const orgIds =
      user.role === 'Viewer'
        ? [user.orgId]
        : await getEffectiveOrgIds(user, this.orgLookup);

    const queryVector = await this.embeddings.embedQuery(safeQ);
    const matches = await this.embeddings.searchByVector(queryVector, {
      orgIds,
      role: user.role,
      userId: user.userId,
    });

    if (matches.length === 0) return [];
    const ids = matches.map((m) => m.taskId);

    const where: FindOptionsWhere<Task> = {
      id: In(ids),
      orgId: In(orgIds),
    };
    if (user.role === 'Viewer') {
      where.assigneeId = user.userId;
    }

    const rows = await this.tasks.find({ where });
    const byId = new Map(rows.map((row) => [row.id, row] as const));

    const results: TaskSearchResult[] = [];
    for (const m of matches) {
      const task = byId.get(m.taskId);
      if (!task) continue; // hydration drop — defense-in-depth
      results.push({
        ...task,
        score: m.similarity,
        mode: 'semantic',
      });
    }
    return results;
  }
}

/**
 * Escape SQL `LIKE` metacharacters in a user-supplied search fragment.
 * Doubles each backslash and prefixes `%` / `_` with a backslash so a
 * user typing `100%` searches for the literal string `100%`, not "any
 * value containing 100". The pattern body that wraps this fragment
 * (leading + trailing `%`) is fixed and not user-controlled.
 */
function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/[%_]/g, '\\$&');
}

function stripServerOwnedKeys<T extends object>(dto: T): T {
  const result = { ...dto } as T & { orgId?: unknown; createdById?: unknown };
  delete result.orgId;
  delete result.createdById;
  return result;
}
