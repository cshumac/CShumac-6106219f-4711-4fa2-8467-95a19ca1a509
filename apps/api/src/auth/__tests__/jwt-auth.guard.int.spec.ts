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
  JWT_STRATEGY_OPTIONS,
  JwtAuthGuard,
  JwtStrategy,
  Public,
} from '@turbo-vets-init/auth';
import request from 'supertest';

const SECRET = 'guard-int-secret';

@Controller('test-route')
class TestRouteController {
  @Get('echo')
  echo(@Req() req: { user?: unknown }): unknown {
    return req.user ?? {};
  }
}

@Controller('test-public')
class TestPublicController {
  @Public()
  @Get('open')
  open(): { ok: boolean } {
    return { ok: true };
  }
}

describe('JwtAuthGuard (global APP_GUARD, integration)', () => {
  let app: INestApplication;
  let jwt: JwtService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret: SECRET, signOptions: { expiresIn: '60s' } }),
      ],
      controllers: [TestRouteController, TestPublicController],
      providers: [
        { provide: JWT_STRATEGY_OPTIONS, useValue: { secret: SECRET } },
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 401 { error: "unauthorized" } when there is no Authorization header', async () => {
    const res = await request(app.getHttpServer())
      .get('/test-route/echo')
      .expect(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
  });

  it('returns 401 { error: "token_expired" } for an expired bearer token', async () => {
    const expired = jwt.sign(
      { sub: 'u-1', email: 'a@b.c', role: 'Viewer', orgId: 'o-1' },
      { secret: SECRET, expiresIn: '-1s' },
    );
    const res = await request(app.getHttpServer())
      .get('/test-route/echo')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(res.body).toEqual({ error: 'token_expired' });
  });

  it('returns 401 { error: "unauthorized" } for a token signed with a different secret', async () => {
    const badSig = jwt.sign(
      { sub: 'u-1', email: 'a@b.c', role: 'Viewer', orgId: 'o-1' },
      { secret: 'WRONG-SECRET' },
    );
    const res = await request(app.getHttpServer())
      .get('/test-route/echo')
      .set('Authorization', `Bearer ${badSig}`)
      .expect(401);
    expect(res.body).toEqual({ error: 'unauthorized' });
  });

  it('returns 200 and exposes the AuthenticatedUser on req.user when the bearer token is valid', async () => {
    const valid = jwt.sign(
      { sub: 'u-1', email: 'a@b.c', role: 'Owner', orgId: 'o-1' },
      { secret: SECRET },
    );
    const res = await request(app.getHttpServer())
      .get('/test-route/echo')
      .set('Authorization', `Bearer ${valid}`)
      .expect(200);
    expect(res.body).toMatchObject({
      userId: 'u-1',
      email: 'a@b.c',
      role: 'Owner',
      orgId: 'o-1',
    });
  });

  it('@Public() opts the route out of the global guard (200 with no token)', async () => {
    const res = await request(app.getHttpServer())
      .get('/test-public/open')
      .expect(200);
    expect(res.body).toEqual({ ok: true });
  });
});
