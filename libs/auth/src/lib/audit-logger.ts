import { Injectable } from '@nestjs/common';

export interface AuditLogEntry {
  action: string;
  userId?: string;
  email?: string;
  details?: Record<string, unknown>;
  timestamp?: Date;
}

export interface AuditLogger {
  log(entry: AuditLogEntry): Promise<void> | void;
}

export const AUDIT_LOGGER = Symbol('AUDIT_LOGGER');

@Injectable()
export class NoopAuditLogger implements AuditLogger {
  // Default binding. Issue 04 replaces this with a DB-backed AuditLog writer.
  log(): void {
    return;
  }
}
