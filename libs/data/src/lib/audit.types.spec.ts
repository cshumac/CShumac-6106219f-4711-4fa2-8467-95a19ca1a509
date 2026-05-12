import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditLogPage,
  AuditLogQuery,
  type AuditLogRecord,
  isAuditAction,
} from './audit.types';

describe('audit.types', () => {
  describe('AUDIT_ACTIONS enum', () => {
    it('declares the canonical audit actions in stable order (covers PRD §F4 + Issue 04 gherkin + Issue 07 chat asked + Issue 10 canary flag + Issue 11 categorize + Issue 14 chat-create)', () => {
      expect([...AUDIT_ACTIONS]).toEqual([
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
      ]);
    });

    it.each([...AUDIT_ACTIONS] as readonly string[])(
      'isAuditAction accepts canonical %p',
      (a) => {
        expect(isAuditAction(a)).toBe(true);
      },
    );

    it.each([
      ['unknown action', 'task_renamed'],
      ['empty string', ''],
      ['null', null],
      ['undefined', undefined],
      ['number', 42],
    ])('isAuditAction rejects %s (%p)', (_label, value) => {
      expect(isAuditAction(value)).toBe(false);
    });
  });

  describe('AuditLogRecord shape', () => {
    it('shapes a row with all required fields including actorId, resourceType, resourceId, createdAt', () => {
      const row: AuditLogRecord = {
        id: 'a-1',
        actorId: 'u-1',
        action: 'task_created',
        resourceType: 'task',
        resourceId: 't-1',
        details: { orgId: 'org-a' },
        createdAt: new Date('2026-05-04T00:00:00Z'),
      };
      expect(row.actorId).toBe('u-1');
      expect(row.action).toBe<AuditAction>('task_created');
      expect(row.resourceType).toBe('task');
      expect(row.resourceId).toBe('t-1');
    });

    it('allows actorId, resourceType, resourceId, details to be null (login_failed for an unknown email has no actorId / resource)', () => {
      const row: AuditLogRecord = {
        id: 'a-2',
        actorId: null,
        action: 'login_failed',
        resourceType: null,
        resourceId: null,
        details: null,
        createdAt: new Date(),
      };
      expect(row.actorId).toBeNull();
      expect(row.resourceType).toBeNull();
      expect(row.resourceId).toBeNull();
    });
  });

  describe('AuditLogQuery validation', () => {
    it('accepts an empty body (every filter optional)', async () => {
      const dto = plainToInstance(AuditLogQuery, {});
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('accepts a fully-specified query (actorId, action, from, to, limit, offset)', async () => {
      const dto = plainToInstance(AuditLogQuery, {
        actorId: 'u-1',
        action: 'task_created',
        from: '2026-05-01T00:00:00.000Z',
        to: '2026-05-04T23:59:59.999Z',
        limit: '50',
        offset: '0',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      // limit/offset arrive from querystring as strings; @Type(() => Number) coerces them
      expect(dto.limit).toBe(50);
      expect(dto.offset).toBe(0);
    });

    it('rejects an unknown action (must be one of AUDIT_ACTIONS)', async () => {
      const dto = plainToInstance(AuditLogQuery, { action: 'task_renamed' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('action');
    });

    it('rejects a non-ISO8601 from date', async () => {
      const dto = plainToInstance(AuditLogQuery, { from: 'yesterday' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('from');
    });

    it('rejects a non-ISO8601 to date', async () => {
      const dto = plainToInstance(AuditLogQuery, { to: '03/05/2026' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('to');
    });

    it('rejects limit below 1', async () => {
      const dto = plainToInstance(AuditLogQuery, { limit: '0' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('limit');
    });

    it('rejects limit above 200 (server-side cap)', async () => {
      const dto = plainToInstance(AuditLogQuery, { limit: '500' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('limit');
    });

    it('rejects negative offset', async () => {
      const dto = plainToInstance(AuditLogQuery, { offset: '-1' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('offset');
    });
  });

  describe('AuditLogPage shape', () => {
    it('describes a paginated response with rows[], total, limit, offset', () => {
      const page: AuditLogPage = {
        rows: [],
        total: 0,
        limit: 50,
        offset: 0,
      };
      expect(Array.isArray(page.rows)).toBe(true);
      expect(page.total).toBe(0);
      expect(page.limit).toBe(50);
      expect(page.offset).toBe(0);
    });
  });
});
