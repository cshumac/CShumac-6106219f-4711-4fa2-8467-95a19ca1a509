import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedUser, Role } from '@turbo-vets-init/data';
import { AUDIT_LOGGER, type AuditLogger } from './audit-logger';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );

    // No @Roles() metadata on the route -> guard is a pass-through.
    if (required === undefined) return true;

    // Bare @Roles() with no list -> any authenticated user passes.
    if (required.length === 0) {
      if (!this.getUser(ctx)) {
        throw new ForbiddenException({
          error: 'forbidden',
          requiredRoles: [],
        });
      }
      return true;
    }

    const user = this.getUser(ctx);
    if (!user) {
      throw new ForbiddenException({
        error: 'forbidden',
        requiredRoles: required,
      });
    }

    if (required.includes(user.role)) return true;

    void this.audit.log({
      action: 'scope_check_denied',
      userId: user.userId,
      email: user.email,
      details: {
        requiredRoles: required,
        actualRole: user.role,
      },
    });

    throw new ForbiddenException({
      error: 'forbidden',
      requiredRoles: required,
    });
  }

  private getUser(ctx: ExecutionContext): AuthenticatedUser | undefined {
    const req = ctx.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    return req?.user;
  }
}
