import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { hashPassword } from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { LlmInteraction } from '../../llm/llm-interaction.entity';
import { Organization } from '../../orgs/organization.entity';
import { Task } from '../../tasks/task.entity';
import { User } from '../../users/user.entity';

interface SeededFixture {
  ownerA: User;
  adminA: User;
  viewerA: User;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * End-to-end integration for issue 13 (stretch C):
 *
 *  - Boots AppModule with the StubLlmClient default (LLM_USE_REAL is unset).
 *  - Drives the AC's gherkin scenarios:
 *      1. Any authenticated user → 200 with `{markdown, generatedAt}`.
 *      2. Markdown contains the three required H2 sections.
 *      3. RBAC scope: Owner sees parent + child orgs; Viewer sees own
 *         assigned only; foreign-org tasks never appear in any user's
 *         standup.
 *      4. StubLlmClient produces canned-template markdown using actual
 *         task titles substituted in.
 *  - Asserts the LlmInteraction row is recorded for the standup turn.
 */
describe('Reports HTTP integration (issue 13 — /reports/standup)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let llmInteractionRepo: Repository<LlmInteraction>;
  let fixture: SeededFixture;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'reports-int-secret';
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
    llmInteractionRepo = moduleRef.get<Repository<LlmInteraction>>(
      getRepositoryToken(LlmInteraction),
    );

    await orgRepo.save([
      orgRepo.create({ id: 'org-a', name: 'OrgA', parentOrgId: null }),
      orgRepo.create({
        id: 'org-a-child',
        name: 'OrgA-child',
        parentOrgId: 'org-a',
      }),
      orgRepo.create({ id: 'org-foreign', name: 'Foreign', parentOrgId: null }),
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
    await llmInteractionRepo.clear();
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

  /**
   * Helper to insert a task and force `updatedAt` to a specific clock so
   * the test can place activity inside / outside the 24h window
   * deterministically. SQLite's UpdateDateColumn rewrites updatedAt on
   * save, so we update via the QueryBuilder after insert.
   */
  async function insertTask(opts: {
    title: string;
    status: 'todo' | 'in_progress' | 'done';
    orgId: string;
    assigneeId?: string;
    tags?: string[];
    updatedAt?: Date;
  }): Promise<Task> {
    const created = await taskRepo.save(
      taskRepo.create({
        title: opts.title,
        description: null,
        category: null,
        priority: null,
        tags: opts.tags ?? [],
        estimatedEffort: null,
        status: opts.status,
        assigneeId: opts.assigneeId ?? null,
        orgId: opts.orgId,
        createdById: 'seed',
      }),
    );
    if (opts.updatedAt) {
      await taskRepo
        .createQueryBuilder()
        .update(Task)
        .set({ updatedAt: opts.updatedAt })
        .where('id = :id', { id: created.id })
        .execute();
    }
    return created;
  }

  it('AC §1: any authenticated user → 200 with {markdown, generatedAt} and the three required sections', async () => {
    const recent = new Date(Date.now() - 2 * HOUR);
    await insertTask({
      title: 'Fix OAuth redirect bug',
      status: 'done',
      orgId: 'org-a',
      updatedAt: recent,
    });
    const res = await request(app.getHttpServer())
      .get('/reports/standup')
      .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
      .expect(200);

    expect(typeof res.body.markdown).toBe('string');
    expect(typeof res.body.generatedAt).toBe('string');
    expect(res.body.markdown).toContain('## Completed in the last 24 hours');
    expect(res.body.markdown).toContain(
      '## Started or updated in the last 24 hours',
    );
    expect(res.body.markdown).toContain('## Blocked or stale');
    // Stub substitutes the actual title into the canned template
    expect(res.body.markdown).toContain('Fix OAuth redirect bug');
  });

  it('AC §3: Owner sees parent + child orgs (effective scope) — no leak from a foreign org', async () => {
    await insertTask({
      title: 'Parent done',
      status: 'done',
      orgId: 'org-a',
      updatedAt: new Date(Date.now() - 2 * HOUR),
    });
    await insertTask({
      title: 'Child done',
      status: 'done',
      orgId: 'org-a-child',
      updatedAt: new Date(Date.now() - 3 * HOUR),
    });
    await insertTask({
      title: 'Foreign GLOBEX_ONLY_SENTINEL leak',
      status: 'done',
      orgId: 'org-foreign',
      updatedAt: new Date(Date.now() - 4 * HOUR),
    });

    const res = await request(app.getHttpServer())
      .get('/reports/standup')
      .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
      .expect(200);

    expect(res.body.markdown).toContain('Parent done');
    expect(res.body.markdown).toContain('Child done');
    expect(res.body.markdown).not.toContain('GLOBEX_ONLY_SENTINEL');
    expect(res.body.markdown).not.toContain('Foreign');
  });

  it('AC §3: Viewer sees ONLY tasks assigned to them in their org — never another user or org', async () => {
    await insertTask({
      title: 'Viewer-assigned task',
      status: 'done',
      orgId: 'org-a',
      assigneeId: fixture.viewerA.id,
      updatedAt: new Date(Date.now() - 2 * HOUR),
    });
    await insertTask({
      title: 'Admin-assigned task',
      status: 'done',
      orgId: 'org-a',
      assigneeId: fixture.adminA.id,
      updatedAt: new Date(Date.now() - 3 * HOUR),
    });
    await insertTask({
      title: 'Foreign same-assignee REPORT_LEAK_SENTINEL',
      status: 'done',
      orgId: 'org-foreign',
      assigneeId: fixture.viewerA.id,
      updatedAt: new Date(Date.now() - 3 * HOUR),
    });

    const res = await request(app.getHttpServer())
      .get('/reports/standup')
      .set('Authorization', `Bearer ${bearer(fixture.viewerA)}`)
      .expect(200);

    expect(res.body.markdown).toContain('Viewer-assigned task');
    expect(res.body.markdown).not.toContain('Admin-assigned task');
    expect(res.body.markdown).not.toContain('REPORT_LEAK_SENTINEL');
  });

  it('AC §4: StubLlmClient (LLM_USE_REAL unset) substitutes actual task titles into the canned template', async () => {
    await insertTask({
      title: 'Migrate legacy DB schema',
      status: 'in_progress',
      tags: ['blocked'],
      orgId: 'org-a',
      updatedAt: new Date(Date.now() - 36 * HOUR),
    });
    const res = await request(app.getHttpServer())
      .get('/reports/standup')
      .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
      .expect(200);

    // Blocked tasks land under "Blocked or stale" with the literal title.
    expect(res.body.markdown).toContain('## Blocked or stale');
    expect(res.body.markdown).toContain('Migrate legacy DB schema');
  });

  it('records one LlmInteraction row per /reports/standup call (issue 10 — H wiring)', async () => {
    await request(app.getHttpServer())
      .get('/reports/standup')
      .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
      .expect(200);

    const rows = await llmInteractionRepo.find({
      where: { route: 'GET /reports/standup' },
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].userId).toBe(fixture.adminA.id);
    expect(rows[0].canaryFlagged).toBe(false);
  });

  it('rejects unauthenticated callers with 401', async () => {
    await request(app.getHttpServer()).get('/reports/standup').expect(401);
  });

  it('quiet day: zero in-window tasks renders all three sections with "No activity."', async () => {
    // Insert one OUT-OF-WINDOW done task — it should NOT show up.
    await insertTask({
      title: 'Old completed work',
      status: 'done',
      orgId: 'org-a',
      updatedAt: new Date(Date.now() - 30 * DAY),
    });
    const res = await request(app.getHttpServer())
      .get('/reports/standup')
      .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
      .expect(200);
    expect(res.body.markdown).toContain('## Completed in the last 24 hours');
    expect((res.body.markdown.match(/No activity\./g) ?? []).length).toBe(3);
    expect(res.body.markdown).not.toContain('Old completed work');
  });
});
