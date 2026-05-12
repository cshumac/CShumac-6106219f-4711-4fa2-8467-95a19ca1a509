import {
  Controller,
  Get,
  INestApplication,
  Req,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import {
  AUDIT_LOGGER,
  type AuditLogger,
  JWT_STRATEGY_OPTIONS,
  JwtAuthGuard,
  JwtStrategy,
  Roles,
  RolesGuard,
} from '@turbo-vets-init/auth';
import request from 'supertest';

const SECRET = 'roles-int-secret';

@Controller('owner-only')
class OwnerOnlyController {
  @Roles('Owner')
  @Get('ping')
  ping(@Req() req: { user?: unknown }): unknown {
    return { ok: true, user: req.user };
  }
}

@Controller('admin-only')
class AdminOnlyController {
  @Roles('Admin')
  @Get('ping')
  ping(): { ok: true } {
    return { ok: true };
  }
}

@Controller('owner-or-admin')
class OwnerOrAdminController {
  @Roles('Owner', 'Admin')
  @Get('ping')
  ping(): { ok: true } {
    return { ok: true };
  }
}

@Controller('any-authed')
class AnyAuthedController {
  // Bare @Roles() — meaning "any authenticated role".
  @Roles()
  @Get('ping')
  ping(): { ok: true } {
    return { ok: true };
  }
}

@Controller('no-roles-decorator')
class NoRolesDecoratorController {
  // No @Roles() at all — guard should pass through.
  @Get('ping')
  ping(): { ok: true } {
    return { ok: true };
  }
}

class RecordingAudit implements AuditLogger {
  public entries: Array<Parameters<AuditLogger['log']>[0]> = [];
  log(entry: Parameters<AuditLogger['log']>[0]): void {
    this.entries.push(entry);
  }
}

function bearer(jwt: JwtService, payload: Record<string, unknown>): string {
  return jwt.sign(payload, { secret: SECRET });
}

describe('RolesGuard (HTTP integration: 200/403, body shape, audit log)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let audit: RecordingAudit;

  beforeAll(async () => {
    audit = new RecordingAudit();

    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret: SECRET, signOptions: { expiresIn: '60s' } }),
      ],
      controllers: [
        OwnerOnlyController,
        AdminOnlyController,
        OwnerOrAdminController,
        AnyAuthedController,
        NoRolesDecoratorController,
      ],
      providers: [
        { provide: JWT_STRATEGY_OPTIONS, useValue: { secret: SECRET } },
        JwtStrategy,
        { provide: AUDIT_LOGGER, useValue: audit },
        // Stack matches production wiring: JwtAuthGuard runs first, RolesGuard second.
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    audit.entries = [];
  });

  it('AC1: ownerA -> @Roles(Owner) returns 200 (parent-org Owner has Owner-level access)', async () => {
    const token = bearer(jwt, {
      sub: 'u-ownerA',
      email: 'owner@a.org',
      role: 'Owner',
      orgId: 'org-a',
    });
    await request(app.getHttpServer())
      .get('/owner-only/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('AC1 (continued): ownerA against a route only Admin can hit -> still 403 (role union, not inherit-up)', async () => {
    const token = bearer(jwt, {
      sub: 'u-ownerA',
      email: 'owner@a.org',
      role: 'Owner',
      orgId: 'org-a',
    });
    const res = await request(app.getHttpServer())
      .get('/admin-only/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(res.body).toEqual({ error: 'forbidden', requiredRoles: ['Admin'] });
  });

  it('AC2: adminAchild -> @Roles(Admin) returns 200', async () => {
    const token = bearer(jwt, {
      sub: 'u-adminAchild',
      email: 'admin@a-child.org',
      role: 'Admin',
      orgId: 'org-a-child',
    });
    await request(app.getHttpServer())
      .get('/admin-only/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('AC3: viewerAchild -> @Roles(Owner, Admin) returns 403 with body {error:"forbidden", requiredRoles:["Owner","Admin"]}', async () => {
    const token = bearer(jwt, {
      sub: 'u-viewerAchild',
      email: 'viewer@a-child.org',
      role: 'Viewer',
      orgId: 'org-a-child',
    });
    const res = await request(app.getHttpServer())
      .get('/owner-or-admin/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(res.body).toEqual({
      error: 'forbidden',
      requiredRoles: ['Owner', 'Admin'],
    });
  });

  it('AC3 (continued): emits a scope_check_denied audit row carrying actor + requiredRoles + actualRole', async () => {
    const token = bearer(jwt, {
      sub: 'u-viewerAchild',
      email: 'viewer@a-child.org',
      role: 'Viewer',
      orgId: 'org-a-child',
    });
    await request(app.getHttpServer())
      .get('/owner-or-admin/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toEqual(
      expect.objectContaining({
        action: 'scope_check_denied',
        userId: 'u-viewerAchild',
        email: 'viewer@a-child.org',
        details: expect.objectContaining({
          requiredRoles: ['Owner', 'Admin'],
          actualRole: 'Viewer',
        }),
      }),
    );
  });

  it('AC4: bare @Roles() (no role list) lets ANY authenticated user through (200)', async () => {
    const token = bearer(jwt, {
      sub: 'u-viewerAchild',
      email: 'viewer@a-child.org',
      role: 'Viewer',
      orgId: 'org-a-child',
    });
    await request(app.getHttpServer())
      .get('/any-authed/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('AC4 (continued): no @Roles() decorator at all leaves the route open to any authed user (200)', async () => {
    const token = bearer(jwt, {
      sub: 'u-viewerAchild',
      email: 'viewer@a-child.org',
      role: 'Viewer',
      orgId: 'org-a-child',
    });
    await request(app.getHttpServer())
      .get('/no-roles-decorator/ping')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('Stack ordering: missing/expired JWT is rejected by JwtAuthGuard BEFORE RolesGuard runs (no audit row)', async () => {
    const res = await request(app.getHttpServer())
      .get('/owner-only/ping')
      .expect(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
    expect(audit.entries).toHaveLength(0);
  });
});
