import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Patch,
  Put,
  Query,
} from '@nestjs/common';
import { Roles } from '@turbo-vets-init/auth';
import {
  type AuditLogPage,
  AuditLogQuery,
} from '@turbo-vets-init/data';
import { DbAuditLogger } from './audit.service';

@Controller('audit-log')
export class AuditController {
  constructor(private readonly audit: DbAuditLogger) {}

  @Roles('Owner', 'Admin')
  @Get()
  list(@Query() query: AuditLogQuery): Promise<AuditLogPage> {
    return this.audit.list(query);
  }

  // Append-only via API: every mutating verb on an audit row returns 405.
  // Bare @Roles() so JwtAuthGuard still rejects unauthenticated callers
  // (401 stays before 405) while any authenticated role can observe the
  // 405 -- the role gate is irrelevant once the verb itself is not allowed.

  @Roles()
  @Put(':id')
  @HttpCode(HttpStatus.METHOD_NOT_ALLOWED)
  rejectPut(): never {
    throw methodNotAllowed();
  }

  @Roles()
  @Patch(':id')
  @HttpCode(HttpStatus.METHOD_NOT_ALLOWED)
  rejectPatch(): never {
    throw methodNotAllowed();
  }

  @Roles()
  @Delete(':id')
  @HttpCode(HttpStatus.METHOD_NOT_ALLOWED)
  rejectDelete(): never {
    throw methodNotAllowed();
  }
}

function methodNotAllowed(): HttpException {
  return new HttpException(
    { error: 'method_not_allowed', reason: 'audit_log_is_append_only' },
    HttpStatus.METHOD_NOT_ALLOWED,
  );
}
