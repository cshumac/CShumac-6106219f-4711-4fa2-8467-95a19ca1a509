import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AUDIT_LOGGER,
  type AuditLogEntry,
  type AuditLogger,
  hashPassword,
} from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { Organization } from '../../orgs/organization.entity';
import { User } from '../../users/user.entity';
import { Task } from '../task.entity';

class RecordingAudit implements AuditLogger {
  public entries: AuditLogEntry[] = [];
  log(entry: AuditLogEntry): void {
    this.entries.push(entry);
  }
}

interface SeededFixture {
  ownerA: User;
  adminAchild: User;
  viewerAchild: User;
  // a second viewer in a-child whose tasks should NOT show up for viewerAchild
  viewerSibling: User;
  ownerB: User;
}

/**
 * RBAC matrix integration covers
 *   { Owner of OrgA, Admin of OrgA-child, Viewer of OrgA-child, Owner of OrgB }
 *   × { POST, GET, PUT, DELETE }
 *   × { own-org, foreign-org, parent-of-foreign-org }
 *
 *   plus body-injection defense and AuditLog emission per AC.
 */
describe('Tasks HTTP integration — RBAC matrix (issue 03)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let audit: RecordingAudit;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let fixture: SeededFixture;

  // Pre-seeded task ids for the matrix
  let taskInOrgA: string;
  let taskInOrgAChild: string;
  let taskInOrgAChildAssignedToViewer: string;
  let taskInOrgB: string;
  let taskInOrgBAssignedToViewer: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'tasks-int-secret';
    process.env.JWT_EXPIRES_IN = '24h';
    process.env.DB_PATH = ':memory:';

    audit = new RecordingAudit();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AUDIT_LOGGER)
      .useValue(audit)
      .compile();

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

    await orgRepo.save([
      orgRepo.create({ id: 'org-a', name: 'OrgA', parentOrgId: null }),
      orgRepo.create({
        id: 'org-a-child',
        name: 'OrgA-child',
        parentOrgId: 'org-a',
      }),
      orgRepo.create({ id: 'org-b', name: 'OrgB', parentOrgId: null }),
    ]);

    const pwHash = await hashPassword('pw');
    const [ownerA, adminAchild, viewerAchild, viewerSibling, ownerB] =
      await userRepo.save([
        userRepo.create({
          email: 'owner@a.org',
          passwordHash: pwHash,
          role: 'Owner',
          orgId: 'org-a',
        }),
        userRepo.create({
          email: 'admin@a-child.org',
          passwordHash: pwHash,
          role: 'Admin',
          orgId: 'org-a-child',
        }),
        userRepo.create({
          email: 'viewer@a-child.org',
          passwordHash: pwHash,
          role: 'Viewer',
          orgId: 'org-a-child',
        }),
        userRepo.create({
          email: 'viewer-sibling@a-child.org',
          passwordHash: pwHash,
          role: 'Viewer',
          orgId: 'org-a-child',
        }),
        userRepo.create({
          email: 'owner@b.org',
          passwordHash: pwHash,
          role: 'Owner',
          orgId: 'org-b',
        }),
      ]);

    fixture = { ownerA, adminAchild, viewerAchild, viewerSibling, ownerB };

    const seeded = await taskRepo.save([
      taskRepo.create({
        title: 'Task in OrgA',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a',
        createdById: ownerA.id,
      }),
      taskRepo.create({
        title: 'Task in OrgA-child (unassigned)',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a-child',
        createdById: adminAchild.id,
      }),
      taskRepo.create({
        title: 'Task in OrgA-child assigned to viewerAchild',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: viewerAchild.id,
        orgId: 'org-a-child',
        createdById: adminAchild.id,
      }),
      taskRepo.create({
        title: 'Task in OrgB',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-b',
        createdById: ownerB.id,
      }),
      taskRepo.create({
        title: 'Task in OrgB assigned to viewerAchild leak trap',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: viewerAchild.id,
        orgId: 'org-b',
        createdById: ownerB.id,
      }),
    ]);
    taskInOrgA = seeded[0].id;
    taskInOrgAChild = seeded[1].id;
    taskInOrgAChildAssignedToViewer = seeded[2].id;
    taskInOrgB = seeded[3].id;
    taskInOrgBAssignedToViewer = seeded[4].id;
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    audit.entries = [];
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

  // ---------- POST /tasks ----------

  describe('POST /tasks (create)', () => {
    it('AC: ownerA POST /tasks with valid body returns 201, task persisted, orgId forced to ownerA.orgId', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Created by ownerA' })
        .expect(201);

      expect(res.body.id).toEqual(expect.any(String));
      expect(res.body.title).toBe('Created by ownerA');
      expect(res.body.orgId).toBe('org-a');
      expect(res.body.createdById).toBe(fixture.ownerA.id);

      const persisted = await taskRepo.findOne({ where: { id: res.body.id } });
      expect(persisted?.orgId).toBe('org-a');
    });

    it('AC body-injection defense: ownerA POST /tasks with {orgId:"org-FORCED-FROM-BODY"} ignores the body orgId and stamps ownerA.orgId', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Injection attempt', orgId: 'org-FORCED-FROM-BODY' })
        .expect(201);

      expect(res.body.orgId).toBe('org-a');
      const persisted = await taskRepo.findOne({ where: { id: res.body.id } });
      expect(persisted?.orgId).toBe('org-a');
    });

    it('AC: viewerAchild POST /tasks returns 403 with body {error:"forbidden", requiredRoles:["Owner","Admin"]} (Viewer cannot create)', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .send({ title: 'Viewer cannot create' })
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        requiredRoles: ['Owner', 'Admin'],
      });
    });

    it('adminAchild POST /tasks succeeds (own-org Admin can create) and orgId is forced to adminAchild.orgId', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({ title: 'Created by adminAchild' })
        .expect(201);

      expect(res.body.orgId).toBe('org-a-child');
      expect(res.body.createdById).toBe(fixture.adminAchild.id);
    });

    it('POST /tasks rejects missing assigneeId with assignee_out_of_scope', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          title: 'Missing assignee rejection',
          assigneeId: 'u-does-not-exist',
        })
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        reason: 'assignee_out_of_scope',
      });
      const persisted = await taskRepo.findOne({
        where: { title: 'Missing assignee rejection' },
      });
      expect(persisted).toBeNull();
    });

    it('POST /tasks rejects a foreign-org assignee with assignee_out_of_scope', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          title: 'Foreign assignee rejection',
          assigneeId: fixture.ownerB.id,
        })
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        reason: 'assignee_out_of_scope',
      });
      const persisted = await taskRepo.findOne({
        where: { title: 'Foreign assignee rejection' },
      });
      expect(persisted).toBeNull();
    });

    it('POST /tasks rejects malformed body (no title) with 400', async () => {
      await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ description: 'no title' })
        .expect(400);
    });

    it('POST /tasks emits AuditLogger.log({action:"task_created"}) with taskId + orgId in details on success', async () => {
      await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Audit me' })
        .expect(201);

      const created = audit.entries.find((e) => e.action === 'task_created');
      expect(created).toBeDefined();
      expect(created).toEqual(
        expect.objectContaining({
          action: 'task_created',
          userId: fixture.ownerA.id,
          email: 'owner@a.org',
          details: expect.objectContaining({ orgId: 'org-a' }),
        }),
      );
    });

    it('POST /tasks with no Authorization header returns 401 (JwtAuthGuard fires before RolesGuard)', async () => {
      await request(app.getHttpServer())
        .post('/tasks')
        .send({ title: 'Anon attempt' })
        .expect(401);
    });
  });

  // ---------- GET /tasks ----------

  describe('GET /tasks (list)', () => {
    it('AC: ownerA GET /tasks returns tasks across {OrgA, OrgA-child} (parent-org Owner inherits child-org tasks)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      const orgIds = (res.body as Array<{ orgId: string }>).map((t) => t.orgId);
      expect(orgIds).toEqual(
        expect.arrayContaining(['org-a', 'org-a-child']),
      );
      // ownerA must NOT see OrgB tasks
      expect(orgIds).not.toContain('org-b');
    });

    it('adminAchild GET /tasks returns tasks scoped to OrgA-child only (no inheritance up to OrgA)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(200);

      const orgIds = (res.body as Array<{ orgId: string }>).map((t) => t.orgId);
      expect(orgIds.length).toBeGreaterThan(0);
      for (const id of orgIds) {
        expect(id).toBe('org-a-child');
      }
    });

    it('AC: viewerAchild GET /tasks returns ONLY tasks where assigneeId === viewerAchild.id (NOT all org tasks)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(200);

      const ids = (res.body as Array<{ id: string; assigneeId: string }>).map(
        (t) => t.id,
      );
      expect(ids).toContain(taskInOrgAChildAssignedToViewer);
      // and must NOT include the other (unassigned) OrgA-child task
      expect(ids).not.toContain(taskInOrgAChild);
      // and must NOT include a foreign-org task even if assigneeId matches
      expect(ids).not.toContain(taskInOrgBAssignedToViewer);
      for (const t of res.body) {
        expect(t.assigneeId).toBe(fixture.viewerAchild.id);
        expect(t.orgId).toBe(fixture.viewerAchild.orgId);
      }
    });

    it('viewerSibling GET /tasks does NOT see viewerAchild-assigned tasks (per-user filter, not org-wide)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.viewerSibling)}`)
        .expect(200);

      const ids = (res.body as Array<{ id: string }>).map((t) => t.id);
      expect(ids).not.toContain(taskInOrgAChildAssignedToViewer);
    });

    it('ownerB GET /tasks sees only OrgB tasks (foreign-org isolation)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerB)}`)
        .expect(200);

      const ids = (res.body as Array<{ id: string }>).map((t) => t.id);
      expect(ids).toContain(taskInOrgB);
      expect(ids).not.toContain(taskInOrgA);
      expect(ids).not.toContain(taskInOrgAChild);
    });
  });

  // ---------- GET /tasks/:id ----------

  describe('GET /tasks/:id (detail)', () => {
    it('ownerA GET /tasks/:id can read a child-org task in effective scope', async () => {
      const res = await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgAChild}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      expect(res.body.id).toBe(taskInOrgAChild);
      expect(res.body.orgId).toBe('org-a-child');
    });

    it('adminAchild GET /tasks/:id can read own-org detail but not parent-org detail', async () => {
      const own = await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgAChild}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(200);

      expect(own.body.id).toBe(taskInOrgAChild);

      await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgA}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(404);
    });

    it('viewerAchild GET /tasks/:id can read own assigned task in own org only', async () => {
      const own = await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgAChildAssignedToViewer}`)
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(200);

      expect(own.body.id).toBe(taskInOrgAChildAssignedToViewer);
      expect(own.body.assigneeId).toBe(fixture.viewerAchild.id);
      expect(own.body.orgId).toBe(fixture.viewerAchild.orgId);

      await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgAChild}`)
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(404);

      await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgBAssignedToViewer}`)
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(404);
    });

    it('ownerB GET /tasks/:id cannot read OrgA detail', async () => {
      await request(app.getHttpServer())
        .get(`/tasks/${taskInOrgA}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerB)}`)
        .expect(404);
    });
  });

  // ---------- PUT /tasks/:id ----------

  describe('PUT /tasks/:id (update)', () => {
    it('AC: ownerA PUT /tasks/:id where task.orgId = OrgA-child returns 200 (parent-org Owner can mutate child-org tasks)', async () => {
      const res = await request(app.getHttpServer())
        .put(`/tasks/${taskInOrgAChild}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Renamed by ownerA into child-org' })
        .expect(200);

      expect(res.body.title).toBe('Renamed by ownerA into child-org');
      expect(res.body.orgId).toBe('org-a-child');
    });

    it('AC: adminAchild PUT /tasks/:id where task.orgId = OrgA returns 403 cross_org (Admin has no parent-of-own-org access)', async () => {
      const res = await request(app.getHttpServer())
        .put(`/tasks/${taskInOrgA}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({ title: 'Admin trying to rewrite parent-org task' })
        .expect(403);

      expect(res.body).toEqual({ error: 'forbidden', reason: 'cross_org' });

      const denied = audit.entries.find(
        (e) => e.action === 'scope_check_denied',
      );
      expect(denied).toBeDefined();
      expect(denied?.details).toEqual(
        expect.objectContaining({
          resourceType: 'task',
          resourceId: taskInOrgA,
        }),
      );
    });

    it('adminAchild PUT /tasks/:id where task.orgId = OrgA-child returns 200 (own-org mutation OK)', async () => {
      // create a fresh task to mutate so other tests don't collide
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Admin own-org target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a-child',
          createdById: fixture.adminAchild.id,
        }),
      );

      const res = await request(app.getHttpServer())
        .put(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({ title: 'Renamed by adminAchild' })
        .expect(200);

      expect(res.body.title).toBe('Renamed by adminAchild');
    });

    it('viewerAchild PUT /tasks/:id returns 403 with body {error:"forbidden", requiredRoles:["Owner","Admin"]} (Viewer cannot mutate, blocked at RolesGuard)', async () => {
      const res = await request(app.getHttpServer())
        .put(`/tasks/${taskInOrgAChild}`)
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .send({ title: 'Viewer cannot' })
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        requiredRoles: ['Owner', 'Admin'],
      });
    });

    it('PUT /tasks/:id rejects orgId-injection in body — orgId stays at the existing value', async () => {
      // create a fresh task to avoid mutating another test's fixture
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Injection target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a-child',
          createdById: fixture.adminAchild.id,
        }),
      );

      await request(app.getHttpServer())
        .put(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'X', orgId: 'org-FORCED-FROM-BODY' })
        .expect(200);

      const persisted = await taskRepo.findOne({ where: { id: fresh.id } });
      expect(persisted?.orgId).toBe('org-a-child');
    });

    it('PUT /tasks/:id rejects a foreign-org assignee with assignee_out_of_scope', async () => {
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Assignee rejection target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a-child',
          createdById: fixture.adminAchild.id,
        }),
      );

      const res = await request(app.getHttpServer())
        .put(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ assigneeId: fixture.ownerA.id })
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        reason: 'assignee_out_of_scope',
      });
      const persisted = await taskRepo.findOne({ where: { id: fresh.id } });
      expect(persisted?.assigneeId).toBeNull();
    });

    it('PUT /tasks/:id accepts assigneeId:null to clear assignment', async () => {
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Clear assignment target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: fixture.viewerAchild.id,
          orgId: 'org-a-child',
          createdById: fixture.adminAchild.id,
        }),
      );

      const res = await request(app.getHttpServer())
        .put(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({ assigneeId: null })
        .expect(200);

      expect(res.body.assigneeId).toBeNull();
      const persisted = await taskRepo.findOne({ where: { id: fresh.id } });
      expect(persisted?.assigneeId).toBeNull();
    });

    it('PUT /tasks/:id returns 404 when the task does not exist', async () => {
      await request(app.getHttpServer())
        .put('/tasks/does-not-exist')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'X' })
        .expect(404);
    });

    it('ownerB PUT /tasks/:id where task.orgId = OrgA returns 403 cross_org (foreign-org write blocked, no parent inheritance to OrgA)', async () => {
      const res = await request(app.getHttpServer())
        .put(`/tasks/${taskInOrgA}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerB)}`)
        .send({ title: 'OrgB owner cannot touch OrgA' })
        .expect(403);

      expect(res.body).toEqual({ error: 'forbidden', reason: 'cross_org' });
    });

    it('PUT /tasks/:id emits AuditLogger.log({action:"task_updated"}) on success', async () => {
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Audit-target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a',
          createdById: fixture.ownerA.id,
        }),
      );

      await request(app.getHttpServer())
        .put(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Edited' })
        .expect(200);

      const updated = audit.entries.find((e) => e.action === 'task_updated');
      expect(updated).toBeDefined();
      expect(updated?.details).toEqual(
        expect.objectContaining({ taskId: fresh.id, orgId: 'org-a' }),
      );
    });
  });

  // ---------- DELETE /tasks/:id ----------

  describe('DELETE /tasks/:id (remove)', () => {
    it('AC: ownerA DELETE /tasks/:id where task.orgId = OrgA-child returns 204 (parent-org Owner can delete child-org tasks)', async () => {
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Delete me',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a-child',
          createdById: fixture.ownerA.id,
        }),
      );

      await request(app.getHttpServer())
        .delete(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(204);

      const after = await taskRepo.findOne({ where: { id: fresh.id } });
      expect(after).toBeNull();
    });

    it('adminAchild DELETE /tasks/:id where task.orgId = OrgA returns 403 cross_org (Admin cannot reach into parent org)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/tasks/${taskInOrgA}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(403);

      expect(res.body).toEqual({ error: 'forbidden', reason: 'cross_org' });
      // and the task is still there
      expect(await taskRepo.findOne({ where: { id: taskInOrgA } })).not.toBeNull();
    });

    it('adminAchild DELETE /tasks/:id where task.orgId = OrgA-child returns 204 (own-org delete OK)', async () => {
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Admin own-org delete target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a-child',
          createdById: fixture.adminAchild.id,
        }),
      );

      await request(app.getHttpServer())
        .delete(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(204);
    });

    it('viewerAchild DELETE /tasks/:id returns 403 {error:"forbidden", requiredRoles:["Owner","Admin"]} (RolesGuard blocks Viewer)', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/tasks/${taskInOrgAChild}`)
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(403);

      expect(res.body).toEqual({
        error: 'forbidden',
        requiredRoles: ['Owner', 'Admin'],
      });
    });

    it('DELETE /tasks/:id returns 404 when the task does not exist', async () => {
      await request(app.getHttpServer())
        .delete('/tasks/does-not-exist')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(404);
    });

    it('DELETE /tasks/:id emits AuditLogger.log({action:"task_deleted"}) carrying taskId + orgId on success', async () => {
      const fresh = await taskRepo.save(
        taskRepo.create({
          title: 'Audit-delete target',
          description: null,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: null,
          orgId: 'org-a',
          createdById: fixture.ownerA.id,
        }),
      );

      await request(app.getHttpServer())
        .delete(`/tasks/${fresh.id}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(204);

      const deleted = audit.entries.find((e) => e.action === 'task_deleted');
      expect(deleted).toBeDefined();
      expect(deleted?.details).toEqual(
        expect.objectContaining({ taskId: fresh.id, orgId: 'org-a' }),
      );
    });
  });
});
