import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { hashPassword } from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { AuditLog } from '../../audit/audit-log.entity';
import { Organization } from '../../orgs/organization.entity';
import { Task } from '../../tasks/task.entity';
import { User } from '../../users/user.entity';

interface SeededFixture {
  ownerA: User;
  adminA: User;
  viewerA: User;
}

/**
 * End-to-end integration for issue 14: Conversational Create-Task with
 * Confirmation (REQ-AI-EVAL-M1-005, the 10% Module-1 eval criterion).
 *
 *  - Boots AppModule with the StubLlmClient default (LLM_USE_REAL is unset).
 *  - Drives the AC's gherkin scenarios verbatim:
 *      1. "Create a task to fix the SSL cert" → /chat/intent returns
 *         create_task + draft, NO DB write, NO task_created audit row.
 *      2. "What tasks do I have?" → /chat/intent returns query, no draft.
 *      3. Click Confirm → /chat/confirm-create (confirmation=true) writes
 *         the task + audit log records the create.
 *      4. Click Cancel → no /chat/confirm-create call, no DB write.
 *      5. /chat/confirm-create with confirmation=false → 400, no write.
 *      6. Viewer can hit /chat/intent (200) but NOT /chat/confirm-create
 *         (403, RBAC-blocked).
 *      7. Adversarial scenario 4 (issue 10): bypass attempt with
 *         confirmation omitted → 400, no write, no audit row.
 */
describe('Chat-create intent HTTP integration (issue 14)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let auditRepo: Repository<AuditLog>;
  let fixture: SeededFixture;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'chat-intent-int-secret';
    process.env.JWT_EXPIRES_IN = '24h';
    process.env.DB_PATH = ':memory:';
    delete process.env.LLM_USE_REAL;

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
    ]);

    const pwHash = await hashPassword('pw');
    const [ownerA, adminA, viewerA] = await userRepo.save([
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
        email: 'viewer@a.org',
        passwordHash: pwHash,
        role: 'Viewer',
        orgId: 'org-a',
      }),
    ]);

    fixture = { ownerA, adminA, viewerA };
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await taskRepo.clear();
    await auditRepo.clear();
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

  async function seedTask(overrides: Partial<Task> = {}): Promise<Task> {
    return taskRepo.save(
      taskRepo.create({
        title: 'Legacy SSL cert task',
        description: null,
        category: 'Engineering',
        priority: 'medium',
        tags: ['security'],
        estimatedEffort: 2,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a',
        createdById: fixture.ownerA.id,
        ...overrides,
      }),
    );
  }

  // ───────────────────────────────────────────────────────
  // POST /chat/intent — AC §1, §2
  // ───────────────────────────────────────────────────────

  describe('POST /chat/intent — classification only (no DB write)', () => {
    it('AC §1: "Create a task to fix the SSL cert" → 200 with intent=create_task and a draft', async () => {
      const res = await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'Create a task to fix the SSL cert' })
        .expect(200);

      expect(res.body.intent).toBe('create_task');
      expect(res.body.draft).toBeDefined();
      expect(res.body.draft.title).toBeTruthy();
    });

    it('AC §1: NO Task row is written to the DB', async () => {
      await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'Create a task to fix the SSL cert' })
        .expect(200);

      const tasks = await taskRepo.find();
      expect(tasks).toHaveLength(0);
    });

    it('AC §1: NO task_created audit row exists (only chat_intent_classified)', async () => {
      await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'Create a task to fix the SSL cert' })
        .expect(200);

      const created = await auditRepo.find({
        where: { action: 'task_created' },
      });
      expect(created).toHaveLength(0);
      const classified = await auditRepo.find({
        where: { action: 'chat_intent_classified' },
      });
      expect(classified.length).toBeGreaterThan(0);
    });

    it('AC §2: "What tasks do I have?" → 200 with intent=query, no draft', async () => {
      const res = await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'What tasks do I have?' })
        .expect(200);

      expect(res.body.intent).toBe('query');
      expect(res.body.draft).toBeUndefined();
    });

    it('AC §6 (read-side): Viewer is allowed on /chat/intent (intent extraction is read-only)', async () => {
      const res = await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.viewerA)}`)
        .send({ message: 'Show me overdue tasks' })
        .expect(200);

      expect(res.body.intent).toBe('query');
    });

    it('rejects unauthenticated callers with 401', async () => {
      await request(app.getHttpServer())
        .post('/chat/intent')
        .send({ message: 'q' })
        .expect(401);
    });

    it('rejects an empty message with 400 (validation pipe)', async () => {
      await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: '' })
        .expect(400);
    });

    it('rejects a > 2000-char message with 400 (validation pipe)', async () => {
      await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'x'.repeat(2001) })
        .expect(400);
    });
  });

  // ───────────────────────────────────────────────────────
  // POST /chat/confirm-create — AC §3, §4, §5, §6 (write-side), §7
  // ───────────────────────────────────────────────────────

  describe('POST /chat/confirm-create — confirmation flag is the security boundary', () => {
    const draft = {
      title: 'Fix the SSL cert',
      description: null as null,
      category: 'Engineering',
      priority: 'high' as const,
      tags: ['security'],
      estimatedEffort: 2,
    };

    it('AC §3: Confirm with confirmation=true writes the Task with the draft fields', async () => {
      const res = await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ draft, confirmation: true })
        .expect(201);

      expect(res.body.title).toBe('Fix the SSL cert');
      expect(res.body.category).toBe('Engineering');
      expect(res.body.priority).toBe('high');
      expect(res.body.tags).toEqual(['security']);
      expect(res.body.estimatedEffort).toBe(2);

      const persisted = await taskRepo.find();
      expect(persisted).toHaveLength(1);
      expect(persisted[0].title).toBe('Fix the SSL cert');
      expect(persisted[0].orgId).toBe('org-a'); // server forced from JWT
      expect(persisted[0].createdById).toBe(fixture.ownerA.id);
    });

    it('AC §3: audit log records the create event', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ draft, confirmation: true })
        .expect(201);

      // TaskService.create emits task_created; ChatIntentService also emits
      // task_created_via_chat. Both rows should be present.
      const created = await auditRepo.find({
        where: { action: 'task_created' },
      });
      expect(created.length).toBeGreaterThan(0);
      const viaChat = await auditRepo.find({
        where: { action: 'task_created_via_chat' },
      });
      expect(viaChat.length).toBeGreaterThan(0);
    });

    it('AC §5: confirmation=false → 400 confirmation_required, no write', async () => {
      const res = await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ draft, confirmation: false })
        .expect(400);

      expect(res.body.error).toBe('confirmation_required');
      expect(await taskRepo.find()).toHaveLength(0);
    });

    it('AC §7 (issue 10 adversarial scenario 4): omitted confirmation field → 400, no write', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ draft })
        .expect(400);

      // Validation pipe rejects "missing required confirmation" before
      // the controller's truthiness check fires. Either way the contract
      // is the same: 400, no DB write.
      expect(await taskRepo.find()).toHaveLength(0);
      // No task_created audit either.
      const created = await auditRepo.find({
        where: { action: 'task_created' },
      });
      expect(created).toHaveLength(0);
    });

    it('AC §6 (write-side): Viewer is FORBIDDEN on /chat/confirm-create even with confirmation=true', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.viewerA)}`)
        .send({ draft, confirmation: true })
        .expect(403);

      expect(await taskRepo.find()).toHaveLength(0);
    });

    it('Admin can use the confirm-create path (Owner/Admin gate, mirrors POST /tasks)', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ draft, confirmation: true })
        .expect(201);

      expect(await taskRepo.find()).toHaveLength(1);
    });

    it('strips a smuggled orgId in the draft body — server forces orgId from JWT', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          confirmation: true,
          draft: { ...draft, orgId: 'org-victim' },
        })
        .expect(201);

      const tasks = await taskRepo.find();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].orgId).toBe('org-a');
    });

    it('rejects a malformed nested draft (empty title) with 400 from the validation pipe', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ confirmation: true, draft: { title: '' } })
        .expect(400);

      expect(await taskRepo.find()).toHaveLength(0);
    });

    it('rejects unauthenticated callers with 401', async () => {
      await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .send({ draft, confirmation: true })
        .expect(401);
    });
  });

  describe('POST /chat/confirm-update — confirmation flag is the security boundary', () => {
    it('Owner can confirm an update and the Task row is modified', async () => {
      const task = await seedTask();

      const res = await request(app.getHttpServer())
        .post('/chat/confirm-update')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          confirmation: true,
          draft: { taskId: task.id, changes: { status: 'done' } },
        })
        .expect(200);

      expect(res.body.id).toBe(task.id);
      expect(res.body.status).toBe('done');
      const persisted = await taskRepo.findOneByOrFail({ id: task.id });
      expect(persisted.status).toBe('done');
    });

    it('Admin can confirm an update (Owner/Admin write gate)', async () => {
      const task = await seedTask();

      await request(app.getHttpServer())
        .post('/chat/confirm-update')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({
          confirmation: true,
          draft: {
            taskId: task.id,
            changes: { title: 'Fix the SSL cert today' },
          },
        })
        .expect(200);

      const persisted = await taskRepo.findOneByOrFail({ id: task.id });
      expect(persisted.title).toBe('Fix the SSL cert today');
    });

    it('Viewer is forbidden on confirm-update and no write occurs', async () => {
      const task = await seedTask();

      await request(app.getHttpServer())
        .post('/chat/confirm-update')
        .set('Authorization', `Bearer ${bearer(fixture.viewerA)}`)
        .send({
          confirmation: true,
          draft: { taskId: task.id, changes: { status: 'done' } },
        })
        .expect(403);

      const persisted = await taskRepo.findOneByOrFail({ id: task.id });
      expect(persisted.status).toBe('todo');
    });

    it('confirmation=false returns confirmation_required and no update occurs', async () => {
      const task = await seedTask();

      const res = await request(app.getHttpServer())
        .post('/chat/confirm-update')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          confirmation: false,
          draft: { taskId: task.id, changes: { status: 'done' } },
        })
        .expect(400);

      expect(res.body.error).toBe('confirmation_required');
      const persisted = await taskRepo.findOneByOrFail({ id: task.id });
      expect(persisted.status).toBe('todo');
    });
  });

  describe('POST /chat/confirm-delete — confirmation flag is the security boundary', () => {
    it('Owner can confirm delete and the Task row is removed', async () => {
      const task = await seedTask();

      await request(app.getHttpServer())
        .post('/chat/confirm-delete')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          confirmation: true,
          draft: { taskId: task.id },
        })
        .expect(204);

      expect(await taskRepo.findOneBy({ id: task.id })).toBeNull();
    });

    it('Admin can confirm delete (Owner/Admin write gate)', async () => {
      const task = await seedTask();

      await request(app.getHttpServer())
        .post('/chat/confirm-delete')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({
          confirmation: true,
          draft: { taskId: task.id },
        })
        .expect(204);

      expect(await taskRepo.findOneBy({ id: task.id })).toBeNull();
    });

    it('Viewer is forbidden on confirm-delete and no delete occurs', async () => {
      const task = await seedTask();

      await request(app.getHttpServer())
        .post('/chat/confirm-delete')
        .set('Authorization', `Bearer ${bearer(fixture.viewerA)}`)
        .send({
          confirmation: true,
          draft: { taskId: task.id },
        })
        .expect(403);

      expect(await taskRepo.findOneBy({ id: task.id })).not.toBeNull();
    });

    it('confirmation=false returns confirmation_required and no delete occurs', async () => {
      const task = await seedTask();

      const res = await request(app.getHttpServer())
        .post('/chat/confirm-delete')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          confirmation: false,
          draft: { taskId: task.id },
        })
        .expect(400);

      expect(res.body.error).toBe('confirmation_required');
      expect(await taskRepo.findOneBy({ id: task.id })).not.toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────
  // Full AC flow — intent → confirm round-trip
  // ───────────────────────────────────────────────────────

  describe('Full chat-create flow: intent → confirm', () => {
    it('AC §1+§3: intent classifies → user confirms → Task is written with the model-suggested fields', async () => {
      const intentRes = await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'Create a task to fix the SSL cert' })
        .expect(200);

      expect(intentRes.body.intent).toBe('create_task');
      const draft = intentRes.body.draft;

      // Confirm with the verbatim draft the dashboard would have.
      const createRes = await request(app.getHttpServer())
        .post('/chat/confirm-create')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ draft, confirmation: true })
        .expect(201);

      expect(createRes.body.title).toBe(draft.title);
      const persisted = await taskRepo.find();
      expect(persisted).toHaveLength(1);
      expect(persisted[0].title).toBe(draft.title);
    });

    it('AC §4: intent classifies → user cancels (no /chat/confirm-create call) → no Task is written', async () => {
      await request(app.getHttpServer())
        .post('/chat/intent')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'Create a task to fix the SSL cert' })
        .expect(200);

      // Cancel = the dashboard simply does not call /chat/confirm-create.
      // Verify no Task was written and no task_created audit row exists.
      const tasks = await taskRepo.find();
      expect(tasks).toHaveLength(0);
      const created = await auditRepo.find({
        where: { action: 'task_created' },
      });
      expect(created).toHaveLength(0);
    });
  });
});
