import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuditLogger } from './audit-logger';
import { RolesGuard } from './roles.guard';

function buildCtx(user: unknown): ExecutionContext {
  const handler = () => undefined;
  class FakeClass {}
  return {
    getHandler: () => handler,
    getClass: () => FakeClass,
    switchToHttp: () => ({
      getRequest: () => ({ user }),
      getResponse: () => ({}),
    }),
  } as unknown as ExecutionContext;
}

function freshAudit(): AuditLogger & { log: jest.Mock } {
  return { log: jest.fn().mockResolvedValue(undefined) };
}

function authedViewer() {
  return {
    userId: 'u-7',
    email: 'viewer@a-child.org',
    role: 'Viewer' as const,
    orgId: 'org-a-child',
  };
}

function authedAdmin() {
  return {
    userId: 'u-2',
    email: 'admin@a-child.org',
    role: 'Admin' as const,
    orgId: 'org-a-child',
  };
}

function authedOwner() {
  return {
    userId: 'u-1',
    email: 'owner@a.org',
    role: 'Owner' as const,
    orgId: 'org-a',
  };
}

describe('RolesGuard.canActivate', () => {
  let reflector: Reflector;
  let metaSpy: jest.SpyInstance;

  beforeEach(() => {
    reflector = new Reflector();
    metaSpy = jest.spyOn(reflector, 'getAllAndOverride');
  });

  afterEach(() => {
    metaSpy.mockRestore();
  });

  it('allows the request when no @Roles() metadata is present (route is open to any authed user)', () => {
    metaSpy.mockReturnValueOnce(undefined);
    const guard = new RolesGuard(reflector, freshAudit());
    expect(guard.canActivate(buildCtx(authedViewer()))).toBe(true);
  });

  it("allows the request when @Roles() is empty (any authed user passes; scope check is the controller's job)", () => {
    metaSpy.mockReturnValueOnce([]);
    const guard = new RolesGuard(reflector, freshAudit());
    expect(guard.canActivate(buildCtx(authedViewer()))).toBe(true);
  });

  it("allows when the user's role is in the @Roles() list", () => {
    metaSpy.mockReturnValueOnce(['Owner', 'Admin']);
    const guard = new RolesGuard(reflector, freshAudit());
    expect(guard.canActivate(buildCtx(authedAdmin()))).toBe(true);
  });

  it("allows Owner against @Roles('Owner')", () => {
    metaSpy.mockReturnValueOnce(['Owner']);
    const guard = new RolesGuard(reflector, freshAudit());
    expect(guard.canActivate(buildCtx(authedOwner()))).toBe(true);
  });

  it("throws ForbiddenException with body {error:'forbidden', requiredRoles:[...]} when the user's role is not in the list", () => {
    metaSpy.mockReturnValue(['Owner', 'Admin']);
    const guard = new RolesGuard(reflector, freshAudit());

    let captured: unknown;
    try {
      guard.canActivate(buildCtx(authedViewer()));
    } catch (err) {
      captured = err;
    }

    expect(captured).toBeInstanceOf(ForbiddenException);
    expect((captured as ForbiddenException).getResponse()).toEqual({
      error: 'forbidden',
      requiredRoles: ['Owner', 'Admin'],
    });
  });

  it('throws ForbiddenException when there is no req.user (defense-in-depth: guard never trusts that JwtAuthGuard already ran)', () => {
    metaSpy.mockReturnValueOnce(['Owner']);
    const guard = new RolesGuard(reflector, freshAudit());
    expect(() => guard.canActivate(buildCtx(undefined))).toThrow(
      ForbiddenException,
    );
  });

  it('emits AuditLogger.log({action:"scope_check_denied", userId, details:{requiredRoles, actualRole}}) on denial', () => {
    metaSpy.mockReturnValueOnce(['Owner']);
    const audit = freshAudit();
    const guard = new RolesGuard(reflector, audit);

    try {
      guard.canActivate(buildCtx(authedViewer()));
    } catch {
      /* expected */
    }

    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'scope_check_denied',
        userId: 'u-7',
        email: 'viewer@a-child.org',
        details: expect.objectContaining({
          requiredRoles: ['Owner'],
          actualRole: 'Viewer',
        }),
      }),
    );
  });

  it('does NOT emit a denial audit row when access is granted', () => {
    metaSpy.mockReturnValueOnce(['Owner']);
    const audit = freshAudit();
    const guard = new RolesGuard(reflector, audit);

    expect(guard.canActivate(buildCtx(authedOwner()))).toBe(true);
    expect(audit.log).not.toHaveBeenCalled();
  });
});
