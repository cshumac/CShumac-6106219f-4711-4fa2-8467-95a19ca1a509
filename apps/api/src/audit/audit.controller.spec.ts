import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuditLogPage, AuditLogQuery } from '@turbo-vets-init/data';
import { AuditController } from './audit.controller';
import { DbAuditLogger } from './audit.service';

describe('AuditController (unit)', () => {
  let controller: AuditController;
  let audit: { list: jest.Mock };

  beforeEach(async () => {
    audit = { list: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [AuditController],
      providers: [{ provide: DbAuditLogger, useValue: audit }],
    }).compile();
    controller = moduleRef.get(AuditController);
  });

  it('list() delegates to DbAuditLogger.list and returns the page verbatim', async () => {
    const page: AuditLogPage = {
      rows: [],
      total: 0,
      limit: 50,
      offset: 0,
    };
    audit.list.mockResolvedValue(page);
    const query = { actorId: 'u-1' } as AuditLogQuery;
    await expect(controller.list(query)).resolves.toBe(page);
    expect(audit.list).toHaveBeenCalledWith(query);
  });

  it('rejectPut throws HttpException with status 405 (audit log is append-only via API)', () => {
    expect(() => controller.rejectPut()).toThrow();
    try {
      controller.rejectPut();
    } catch (err: unknown) {
      const e = err as { getStatus: () => number; getResponse: () => unknown };
      expect(e.getStatus()).toBe(HttpStatus.METHOD_NOT_ALLOWED);
      expect(e.getResponse()).toEqual({
        error: 'method_not_allowed',
        reason: 'audit_log_is_append_only',
      });
    }
  });

  it('rejectPatch throws HttpException with status 405', () => {
    expect(() => controller.rejectPatch()).toThrow();
    try {
      controller.rejectPatch();
    } catch (err: unknown) {
      const e = err as { getStatus: () => number };
      expect(e.getStatus()).toBe(HttpStatus.METHOD_NOT_ALLOWED);
    }
  });

  it('rejectDelete throws HttpException with status 405', () => {
    expect(() => controller.rejectDelete()).toThrow();
    try {
      controller.rejectDelete();
    } catch (err: unknown) {
      const e = err as { getStatus: () => number };
      expect(e.getStatus()).toBe(HttpStatus.METHOD_NOT_ALLOWED);
    }
  });
});
