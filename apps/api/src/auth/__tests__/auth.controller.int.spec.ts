import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { hashPassword } from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { User } from '../../users/user.entity';

describe('AuthController (integration)', () => {
  let app: INestApplication;
  let userRepo: Repository<User>;
  let jwt: JwtService;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret';
    process.env.JWT_EXPIRES_IN = '24h';
    process.env.DB_PATH = ':memory:';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    userRepo = moduleRef.get<Repository<User>>(getRepositoryToken(User));
    jwt = moduleRef.get(JwtService);

    await userRepo.save({
      email: 'owner@a.org',
      passwordHash: await hashPassword('pw'),
      role: 'Owner',
      orgId: 'o-1',
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('POST /auth/login with valid credentials returns 200 and a verifiable JWT carrying sub/email/role/orgId', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'owner@a.org', password: 'pw' })
      .expect(200);

    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.expiresIn).toEqual(expect.any(Number));

    const payload = await jwt.verifyAsync<JwtPayload>(res.body.accessToken);
    expect(payload).toMatchObject({
      email: 'owner@a.org',
      role: 'Owner',
      orgId: 'o-1',
    });
    expect(payload.sub).toEqual(expect.any(String));
  });

  it('POST /auth/login with wrong password returns 401 { error: "invalid_credentials" }', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'owner@a.org', password: 'WRONG' })
      .expect(401);

    expect(res.body).toEqual({ error: 'invalid_credentials' });
  });

  it('POST /auth/login with an unknown email returns 401 { error: "invalid_credentials" } (identical body, no field-leak)', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'ghost@a.org', password: 'pw' })
      .expect(401);

    expect(res.body).toEqual({ error: 'invalid_credentials' });
  });

  it('POST /auth/login with malformed body returns 400 (ValidationPipe rejects missing fields)', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'owner@a.org' })
      .expect(400);
  });

  it('GET /auth/me with a valid bearer token returns the AuthenticatedUser projected from the JWT', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'owner@a.org', password: 'pw' })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(200);

    expect(res.body).toMatchObject({
      email: 'owner@a.org',
      role: 'Owner',
      orgId: 'o-1',
    });
    expect(res.body.userId).toEqual(expect.any(String));
  });
});
