import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AuditLogEntry, AuditLogger } from '@turbo-vets-init/auth';
import {
  type AuditAction,
  type AuditLogPage,
  type AuditLogQuery,
  isAuditAction,
} from '@turbo-vets-init/data';
import { Between, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';

const DEFAULT_LIMIT = 50;
const MAX_DETAILS_STRING = 500;

/**
 * Keys whose values must NEVER reach the audit row, even if a caller
 * passes them in `details`. The list is small and deliberate — it
 * targets the specific shapes that show up at the AuditLogger boundary
 * (incoming bcrypt hashes, raw passwords, JWTs, Authorization headers).
 * Match is case-insensitive against the key name.
 */
const REDACT_KEYS = new Set(
  [
    'password',
    'passwordhash',
    'passwd',
    'token',
    'accesstoken',
    'refreshtoken',
    'authorization',
    'jwt',
    'secret',
    'apikey',
  ].map((k) => k.toLowerCase()),
);

const TASK_ACTIONS: ReadonlySet<AuditAction> = new Set([
  'task_created',
  'task_updated',
  'task_deleted',
]);

@Injectable()
export class DbAuditLogger implements AuditLogger {
  constructor(
    @InjectRepository(AuditLog)
    private readonly rows: Repository<AuditLog>,
  ) {}

  async log(entry: AuditLogEntry): Promise<void> {
    const action = entry.action as AuditAction;
    const merged = mergeEmail(entry.email, entry.details);
    const { resourceType, resourceId } = extractResource(action, merged);
    const sanitizedDetails = sanitizeDetails(merged);

    const row = this.rows.create({
      actorId: entry.userId ?? null,
      action,
      resourceType,
      resourceId,
      details: sanitizedDetails,
    });
    await this.rows.save(row);
  }

  async list(query: AuditLogQuery): Promise<AuditLogPage> {
    const limit =
      typeof query.limit === 'number' ? query.limit : DEFAULT_LIMIT;
    const offset = typeof query.offset === 'number' ? query.offset : 0;

    const where: Record<string, unknown> = {};
    if (query.actorId) where['actorId'] = query.actorId;
    if (query.action && isAuditAction(query.action))
      where['action'] = query.action;

    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;
    if (fromDate && toDate) {
      where['createdAt'] = Between(fromDate, toDate);
    } else if (fromDate) {
      where['createdAt'] = MoreThanOrEqual(fromDate);
    } else if (toDate) {
      where['createdAt'] = LessThanOrEqual(toDate);
    }

    const [rows, total] = await this.rows.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    return { rows, total, limit, offset };
  }
}

/**
 * The libs/auth AuditLogger interface puts `email` at the top level of an
 * entry, but the persisted row only has `details` for non-indexed context.
 * Merge the email into details before insert so it survives in the audit
 * trail (callers like AuthService.login pass {action, userId, email} with
 * no details — without this, the email would be dropped on the floor).
 */
function mergeEmail(
  email: string | undefined,
  details: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (email === undefined) return details;
  return { ...(details ?? {}), email };
}

function extractResource(
  action: AuditAction,
  details: Record<string, unknown> | undefined,
): { resourceType: string | null; resourceId: string | null } {
  if (!details) return { resourceType: null, resourceId: null };

  if (TASK_ACTIONS.has(action)) {
    const taskId = pickString(details, 'taskId');
    return { resourceType: taskId ? 'task' : null, resourceId: taskId };
  }

  // scope_check_denied (TaskService cross-org path) and llm_canary_flagged
  // both pass resourceType/resourceId through `details`. Mirror them up to
  // the indexed columns when present; null otherwise (RolesGuard role-only
  // path passes only requiredRoles + actualRole).
  const resourceType = pickString(details, 'resourceType');
  const resourceId = pickString(details, 'resourceId');
  return { resourceType, resourceId };
}

function pickString(
  obj: Record<string, unknown>,
  key: string,
): string | null {
  const v = obj[key];
  return typeof v === 'string' ? v : null;
}

function sanitizeDetails(
  details: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (details === undefined || details === null) return null;
  return sanitizeRecord(details, 0) as Record<string, unknown>;
}

function sanitizeRecord(value: unknown, depth: number): unknown {
  if (depth > 5) return null; // defensive: don't blow up on cycles or very nested payloads
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > MAX_DETAILS_STRING
      ? value.slice(0, MAX_DETAILS_STRING)
      : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.map((v) => sanitizeRecord(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEYS.has(k.toLowerCase())) continue; // strip secrets entirely
      out[k] = sanitizeRecord(v, depth + 1);
    }
    return out;
  }
  return null;
}
