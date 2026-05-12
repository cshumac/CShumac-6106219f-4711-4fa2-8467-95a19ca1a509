import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { hashPassword } from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { Organization } from '../../orgs/organization.entity';
import { Task } from '../../tasks/task.entity';
import { User } from '../../users/user.entity';
import { AuditLog } from '../audit-log.entity';

interface SeededFixture {
  ownerA: User;
  adminA: User;
  viewerAchild: User;
}

/**
 * End-to-end integration for issue 04: real DB-backed AuditLogger.
 *
 *  - Verifies the swap from NoopAuditLogger to DbAuditLogger by booting
 *    AppModule WITHOUT .overrideProvider(AUDIT_LOGGER) — so the real
 *    writer fires for every emitted action.
 *  - Drives login + task CRUD + a viewer-403 to generate every action
 *    in the AC matrix, then asserts via the AuditLog repo that exactly
 *    one row was written per triggering operation.
 *  - Drives GET /audit-log to verify Owner/Admin filters/pagination/sort
 *    + Viewer 403 + PUT/DELETE 405 (append-only via API).
 *  - Pins the redaction guarantees end-to-end (failed-login row carries
 *    attempted email but NOT password).
 */
describe('Audit log HTTP integration (issue 04)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let auditRepo: Repository<AuditLog>;
  let fixture: SeededFixture;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'audit-int-secret';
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

    jwt = moduleRef.get(JwtService);
    userRepo = moduleRef.get<Repository<User>>(getRepositoryToken(User));
    orgRepo = moduleRef.get<Repository<Organization>>(
      getRepositoryToken(Organization),
    );
    taskRepo = moduleRef.get<Repository<Task>>(getRepositoryToken(Task));
    auditRepo = moduleRef.get<Repository<AuditLog>>(
      getRepositoryToken(AuditLog),
    );

    await orgRepo.save([
      orgRepo.create({ id: 'org-a', name: 'OrgA', parentOrgId: null }),
      orgRepo.create({
        id: 'org-a-child',
        name: 'OrgA-child',
        parentOrgId: 'org-a',
      }),
    ]);

    const pwHash = await hashPassword('pw');
    const [ownerA, adminA, viewerAchild] = await userRepo.save([
      userRepo.create({
        email: 'owner@a.org',
        passwordHash: pwHash,
        role: 'Owner',
        orgId: 'org-a',
      }),
      userRepo.create({
        email: 'admin@a.org',
        passwordHash: pwHash,
        role: 'Admin',
        orgId: 'org-a',
      }),
      userRepo.create({
        email: 'viewer@a-child.org',
        passwordHash: pwHash,
        role: 'Viewer',
        orgId: 'org-a-child',
      }),
    ]);

    fixture = { ownerA, adminA, viewerAchild };
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    // Clear audit + tasks between cases so each test starts from a known
    // state. Users + orgs stay seeded across the whole describe.
    await auditRepo.clear();
    await taskRepo.clear();
  });

  function bearer(user: User): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      orgId: user.orgId,
    };
    return jwt.sign(payload);
  }

  // ---------- Row emission per AC matrix ----------

  describe('emits exactly one AuditLog row per triggering operation', () => {
    it('login_succeeded: POST /auth/login (valid creds) appends one row with actorId=user.id', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'owner@a.org', password: 'pw' })
        .expect(200);

      const rows = await auditRepo.find({
        where: { action: 'login_succeeded' },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].actorId).toBe(fixture.ownerA.id);
      expect(rows[0].createdAt).toBeInstanceOf(Date);
    });

    it('login_failed: POST /auth/login (wrong password) appends one row, redacts the password but keeps attempted email', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'owner@a.org', password: 'super-secret-attempt' })
        .expect(401);

      const rows = await auditRepo.find({
        where: { action: 'login_failed' },
      });
      expect(rows).toHaveLength(1);
      const serialized = JSON.stringify(rows[0]);
      expect(serialized).not.toContain('super-secret-attempt');
      expect(serialized).not.toMatch(/passwordHash/i);
      // attempted email is still useful for forensics — kept
      expect(serialized).toContain('owner@a.org');
    });

    it('task_created / task_updated / task_deleted: each task op appends exactly one row carrying resourceType="task" + resourceId=taskId', async () => {
      const create = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Audit me' })
        .expect(201);
      const taskId = create.body.id as string;

      await request(app.getHttpServer())
        .put(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Edited' })
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(204);

      const created = await auditRepo.find({
        where: { action: 'task_created' },
      });
      const updated = await auditRepo.find({
        where: { action: 'task_updated' },
      });
      const deleted = await auditRepo.find({
        where: { action: 'task_deleted' },
      });
      expect(created).toHaveLength(1);
      expect(updated).toHaveLength(1);
      expect(deleted).toHaveLength(1);
      for (const row of [...created, ...updated, ...deleted]) {
        expect(row.resourceType).toBe('task');
        expect(row.resourceId).toBe(taskId);
        expect(row.actorId).toBe(fixture.ownerA.id);
      }
    });

    it('scope_check_denied: viewerAchild POST /tasks (Viewer cannot create) appends a row carrying requiredRoles + actualRole', async () => {
      await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .send({ title: 'Viewer cannot create' })
        .expect(403);

      const rows = await auditRepo.find({
        where: { action: 'scope_check_denied' },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].actorId).toBe(fixture.viewerAchild.id);
      expect(rows[0].details).toEqual(
        expect.objectContaining({
          requiredRoles: ['Owner', 'Admin'],
          actualRole: 'Viewer',
        }),
      );
    });
  });

  // ---------- GET /audit-log filters + sort + pagination ----------

  describe('GET /audit-log (Owner/Admin only, filters + sort desc + pagination)', () => {
    beforeEach(async () => {
      // Seed a few rows directly for deterministic listing tests.
      const t0 = new Date('2026-05-01T12:00:00.000Z');
      const t1 = new Date('2026-05-02T12:00:00.000Z');
      const t2 = new Date('2026-05-03T12:00:00.000Z');
      const t3 = new Date('2026-05-04T12:00:00.000Z');
      // Bypass the @CreateDateColumn default by passing createdAt explicitly.
      await auditRepo.save([
        auditRepo.create({
          actorId: fixture.ownerA.id,
          action: 'login_succeeded',
          resourceType: null,
          resourceId: null,
          details: null,
          createdAt: t0,
        }),
        auditRepo.create({
          actorId: fixture.ownerA.id,
          action: 'task_created',
          resourceType: 'task',
          resourceId: 't-A',
          details: { taskId: 't-A', orgId: 'org-a' },
          createdAt: t1,
        }),
        auditRepo.create({
          actorId: fixture.adminA.id,
          action: 'task_created',
          resourceType: 'task',
          resourceId: 't-B',
          details: { taskId: 't-B', orgId: 'org-a' },
          createdAt: t2,
        }),
        auditRepo.create({
          actorId: fixture.adminA.id,
          action: 'task_deleted',
          resourceType: 'task',
          resourceId: 't-B',
          details: { taskId: 't-B', orgId: 'org-a' },
          createdAt: t3,
        }),
      ]);
    });

    it('AC: ownerA GET /audit-log returns 200 with rows sorted desc by createdAt + total/limit/offset metadata', async () => {
      const res = await request(app.getHttpServer())
        .get('/audit-log')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      expect(res.body.total).toBe(4);
      expect(typeof res.body.limit).toBe('number');
      expect(res.body.offset).toBe(0);
      expect(res.body.rows).toHaveLength(4);

      const stamps = (res.body.rows as Array<{ createdAt: string }>).map((r) =>
        new Date(r.createdAt).getTime(),
      );
      const sorted = [...stamps].sort((a, b) => b - a);
      expect(stamps).toEqual(sorted);
    });

    it('Admin GET /audit-log also returns 200 (Owner/Admin role gate, not Owner-only)', async () => {
      await request(app.getHttpServer())
        .get('/audit-log')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);
    });

    it('filter actorId: returns only rows where actorId matches', async () => {
      const res = await request(app.getHttpServer())
        .get(`/audit-log?actorId=${fixture.adminA.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      expect(res.body.total).toBe(2);
      for (const row of res.body.rows) {
        expect(row.actorId).toBe(fixture.adminA.id);
      }
    });

    it('filter action: returns only rows where action matches', async () => {
      const res = await request(app.getHttpServer())
        .get('/audit-log?action=task_created')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      expect(res.body.total).toBe(2);
      for (const row of res.body.rows) {
        expect(row.action).toBe('task_created');
      }
    });

    it('filter from/to: returns only rows in [from, to] inclusive', async () => {
      const res = await request(app.getHttpServer())
        .get(
          '/audit-log?from=2026-05-02T00:00:00.000Z&to=2026-05-03T23:59:59.999Z',
        )
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      // Should match the two rows on 2026-05-02 and 2026-05-03 only.
      expect(res.body.total).toBe(2);
      for (const row of res.body.rows) {
        const t = new Date(row.createdAt).getTime();
        expect(t).toBeGreaterThanOrEqual(
          new Date('2026-05-02T00:00:00.000Z').getTime(),
        );
        expect(t).toBeLessThanOrEqual(
          new Date('2026-05-03T23:59:59.999Z').getTime(),
        );
      }
    });

    it('limit + offset: paginate the desc-sorted feed (limit=2 offset=2 returns the older half)', async () => {
      const page1 = await request(app.getHttpServer())
        .get('/audit-log?limit=2&offset=0')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const page2 = await request(app.getHttpServer())
        .get('/audit-log?limit=2&offset=2')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      expect(page1.body.rows).toHaveLength(2);
      expect(page2.body.rows).toHaveLength(2);
      expect(page1.body.total).toBe(4);
      expect(page2.body.total).toBe(4);
      // No overlap between pages
      const idsPage1 = (page1.body.rows as Array<{ id: string }>).map(
        (r) => r.id,
      );
      const idsPage2 = (page2.body.rows as Array<{ id: string }>).map(
        (r) => r.id,
      );
      expect(idsPage1.filter((id) => idsPage2.includes(id))).toEqual([]);
    });

    it('rejects malformed querystring (action=not-a-real-action) with 400', async () => {
      await request(app.getHttpServer())
        .get('/audit-log?action=not-a-real-action')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(400);
    });
  });

  // ---------- Role gate: Viewer denied ----------

  describe('role gate', () => {
    it('AC: viewerAchild GET /audit-log returns 403 with body {error:"forbidden", requiredRoles:["Owner","Admin"]}', async () => {
      const res = await request(app.getHttpServer())
        .get('/audit-log')
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        requiredRoles: ['Owner', 'Admin'],
      });
    });

    it('GET /audit-log without a bearer token returns 401 (JwtAuthGuard fires first)', async () => {
      await request(app.getHttpServer()).get('/audit-log').expect(401);
    });
  });

  // ---------- Append-only via API: 405 on PUT/DELETE ----------

  describe('append-only via API', () => {
    it('AC: PUT /audit-log/:id returns 405 (audit log mutations are server-internal)', async () => {
      await request(app.getHttpServer())
        .put('/audit-log/some-id')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ details: { evil: true } })
        .expect(405);
    });

    it('AC: DELETE /audit-log/:id returns 405 (audit log mutations are server-internal)', async () => {
      await request(app.getHttpServer())
        .delete('/audit-log/some-id')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(405);
    });

    it('PATCH /audit-log/:id also returns 405 (no mutation verbs at all)', async () => {
      await request(app.getHttpServer())
        .patch('/audit-log/some-id')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ details: { evil: true } })
        .expect(405);
    });
  });
});
