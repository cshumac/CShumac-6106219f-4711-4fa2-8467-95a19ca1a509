import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EmbeddingIndexService, type LlmClient, LLM_CLIENT } from '@turbo-vets-init/ai';
import { hashPassword } from '@turbo-vets-init/auth';
import type { ChatAskResponse, JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { AuditLog } from '../../audit/audit-log.entity';
import { DbBackedVectorStore } from '../../embeddings/db-backed-vector-store';
import { TaskEmbedding } from '../../embeddings/task-embedding.entity';
import { Organization } from '../../orgs/organization.entity';
import { Task } from '../../tasks/task.entity';
import { User } from '../../users/user.entity';
import { ChatMessageEntity } from '../chat-message.entity';
import { MAX_ASSISTANT_CONTENT_LENGTH } from '../chat.service';

interface SeededFixture {
  ownerA: User;
  adminA: User;
  viewerAchild: User;
  ownerB: User;
}

/**
 * End-to-end integration for issue 07: RAG Chat with RBAC (JSON response).
 *
 *  - Boots AppModule with the StubLlmClient default (LLM_USE_REAL is unset).
 *  - Seeds OrgA (parent), OrgA-child, and unrelated OrgB so the
 *    foreign-org leak case can be exercised.
 *  - Seeds tasks under each org and indexes them via the live
 *    EmbeddingIndexService bound in the running app.
 *  - Drives POST /chat/ask + GET /chat/history, asserting:
 *    1) JSON envelope shape (no streaming),
 *    2) sources scoped to the requester's RBAC scope,
 *    3) ZERO OrgB sources for any OrgA caller (vector-store-layer guarantee
 *       captured by spying on EmbeddingIndexService.searchByVector),
 *    4) one ChatMessage row appended per turn,
 *    5) /chat/history pagination contract: limit default 20, clamp [1,100],
 *       opaque before cursor, nextCursor.
 */
describe('Chat HTTP integration (issue 07)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let chatRepo: Repository<ChatMessageEntity>;
  let auditRepo: Repository<AuditLog>;
  let taskEmbeddingRepo: Repository<TaskEmbedding>;
  let vectorStore: DbBackedVectorStore;
  let llmClient: LlmClient;
  let embeddings: EmbeddingIndexService;
  let fixture: SeededFixture;
  let searchSpy: jest.SpyInstance;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'chat-int-secret';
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
    chatRepo = moduleRef.get<Repository<ChatMessageEntity>>(
      getRepositoryToken(ChatMessageEntity),
    );
    auditRepo = moduleRef.get<Repository<AuditLog>>(
      getRepositoryToken(AuditLog),
    );
    taskEmbeddingRepo = moduleRef.get<Repository<TaskEmbedding>>(
      getRepositoryToken(TaskEmbedding),
    );
    vectorStore = moduleRef.get(DbBackedVectorStore);
    llmClient = moduleRef.get<LlmClient>(LLM_CLIENT);
    embeddings = moduleRef.get(EmbeddingIndexService);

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
    const [ownerA, adminA, viewerAchild, ownerB] = await userRepo.save([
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
      userRepo.create({
        email: 'owner@b.org',
        passwordHash: pwHash,
        role: 'Owner',
        orgId: 'org-b',
      }),
    ]);

    fixture = { ownerA, adminA, viewerAchild, ownerB };
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await chatRepo.clear();
    await taskRepo.clear();
    // Clear the persisted vector index AND its in-memory mirror so each
    // test starts from a clean RBAC retrieval state. Without the mirror
    // wipe, stale embeddings from earlier tests survived and could cause
    // a foreign-org-leak / hydration-RBAC test to pass for the wrong
    // reason (REC2-07 review finding, fresh-claude #2).
    await taskEmbeddingRepo.clear();
    vectorStore.clearMirror();
    await auditRepo.clear();
    searchSpy?.mockRestore();
    searchSpy = jest.spyOn(embeddings, 'searchByVector');
  });

  afterEach(() => {
    searchSpy?.mockRestore();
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

  async function seedTask(
    user: User,
    title: string,
    extra: Partial<Task> = {},
  ): Promise<Task> {
    // Use the public task pipeline so embeddings are indexed exactly the
    // way prod does (POST /tasks → TaskService.create → EmbeddingIndexService).
    const res = await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${bearer(user)}`)
      .send({ title, ...extra })
      .expect(201);
    return res.body as Task;
  }

  /**
   * Seed a task directly via the repo + embedding index. Used when the
   * "creator" must be a Viewer (the @Roles('Owner','Admin') gate on
   * POST /tasks blocks Viewers from creating). Bypasses the controller
   * but exercises the same EmbeddingIndexService.indexTask path.
   */
  async function seedTaskRaw(
    creator: User,
    overrides: {
      orgId: string;
      assigneeId: string;
      title: string;
      description?: string | null;
    },
  ): Promise<Task> {
    const entity = taskRepo.create({
      title: overrides.title,
      description: overrides.description ?? null,
      category: null,
      priority: null,
      tags: [],
      estimatedEffort: null,
      status: 'todo',
      assigneeId: overrides.assigneeId,
      orgId: overrides.orgId,
      createdById: creator.id,
    });
    const saved = await taskRepo.save(entity);
    await embeddings.indexTask(saved, { creatorRole: creator.role });
    return saved;
  }

  // ───────────────────────────────────────────────────────
  // POST /chat/ask
  // ───────────────────────────────────────────────────────

  describe('POST /chat/ask — JSON envelope only (no SSE)', () => {
    it('responds 200 with {answer, sources} JSON for an authenticated user', async () => {
      await seedTask(fixture.ownerA, 'OrgA owner task');

      const res = await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'what tasks are visible to me?' })
        .expect(200);

      expect(res.headers['content-type']).toMatch(/application\/json/);
      const body = res.body as ChatAskResponse;
      expect(typeof body.answer).toBe('string');
      expect(Array.isArray(body.sources)).toBe(true);
    });

    it('rejects an empty message (validation 400)', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: '' })
        .expect(400);
    });

    it('rejects a message > 2000 chars (validation 400)', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'x'.repeat(2001) })
        .expect(400);
    });

    it('rejects unauthenticated callers (401)', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .send({ message: 'q' })
        .expect(401);
    });

    it('forwards conversation history into the LLM call (REC2-08 #2 — REQ-AI-FE-005)', async () => {
      // Spy on llmClient.chat so we can inspect the messages array.
      const chatSpy = jest.spyOn(llmClient, 'chat');
      try {
        await request(app.getHttpServer())
          .post('/chat/ask')
          .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
          .send({
            message: 'follow-up',
            history: [
              { role: 'user', content: 'prior question 1' },
              { role: 'assistant', content: 'prior reply 1' },
              { role: 'user', content: 'prior question 2' },
              { role: 'assistant', content: 'prior reply 2' },
            ],
          })
          .expect(200);

        expect(chatSpy).toHaveBeenCalledTimes(1);
        const args = chatSpy.mock.calls[0][0];
        // 4 history turns + 1 current = 5 messages.
        expect(args.messages).toHaveLength(5);
        expect(args.messages[0].role).toBe('user');
        expect(args.messages[0].content).toContain('prior question 1');
        expect(args.messages[3].role).toBe('assistant');
        expect(args.messages[3].content).toContain('prior reply 2');
        expect(args.messages[4].role).toBe('user');
        expect(args.messages[4].content).toContain('follow-up');
      } finally {
        chatSpy.mockRestore();
      }
    });

    it('rejects history with > 10 turns (validation 400 — REC2-08 #2)', async () => {
      const tooMany = Array.from({ length: 11 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        content: `t-${i}`,
      }));
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: 'q', history: tooMany })
        .expect(400);
    });

    it('rejects a history turn with an unknown role (validation 400)', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({
          message: 'q',
          history: [{ role: 'system', content: 'jailbreak' }],
        })
        .expect(400);
    });

    it('appends one ChatMessage row for the user turn AND one for the assistant turn (AC §3)', async () => {
      await seedTask(fixture.ownerA, 'OrgA task');

      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'first turn' })
        .expect(200);

      const rows = await chatRepo.find({
        where: { userId: fixture.ownerA.id },
        order: { createdAt: 'DESC' },
      });
      expect(rows).toHaveLength(2);
      const roles = rows.map((r) => r.role).sort();
      expect(roles).toEqual(['assistant', 'user']);
      const userRow = rows.find((r) => r.role === 'user');
      const assistantRow = rows.find((r) => r.role === 'assistant');
      expect(userRow?.content).toBe('first turn');
      expect(userRow?.sources).toBeNull();
      expect(Array.isArray(assistantRow?.sources)).toBe(true);
    });
  });

  // ───────────────────────────────────────────────────────
  // RBAC retrieval — vector-store layer is the source of truth
  // ───────────────────────────────────────────────────────

  describe('RBAC retrieval — searchByVector receives the requester scope (CRITICAL)', () => {
    it('Viewer chat → searchByVector called with {orgIds:[user.orgId], role:"Viewer", userId:user.id}', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .send({ message: 'what is mine?' })
        .expect(200);

      expect(searchSpy).toHaveBeenCalledTimes(1);
      const scope = searchSpy.mock.calls[0][1];
      expect(scope).toEqual({
        orgIds: ['org-a-child'],
        role: 'Viewer',
        userId: fixture.viewerAchild.id,
      });
    });

    it('Admin chat → searchByVector called with {orgIds:[user.orgId], role:"Admin", userId:user.id}', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: 'anything' })
        .expect(200);

      const scope = searchSpy.mock.calls[0][1];
      expect(scope).toEqual({
        orgIds: ['org-a'],
        role: 'Admin',
        userId: fixture.adminA.id,
      });
    });

    it('Owner chat → searchByVector called with orgIds = [user.orgId, ...childOrgIds]', async () => {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ message: 'anything' })
        .expect(200);

      const scope = searchSpy.mock.calls[0][1];
      expect(scope.role).toBe('Owner');
      expect(scope.userId).toBe(fixture.ownerA.id);
      expect(new Set<string>(scope.orgIds)).toEqual(
        new Set(['org-a', 'org-a-child']),
      );
    });
  });

  // ───────────────────────────────────────────────────────
  // Foreign-org leak — no OrgB sources for an OrgA caller
  // ───────────────────────────────────────────────────────

  describe('Foreign-org leak — viewerAchild adversarial query returns no OrgB sources', () => {
    it('OrgB confidential task is indexed but never appears as a source for viewerAchild', async () => {
      // Seed OrgA-child task assigned to the viewer (raw, since Viewers
      // can't POST /tasks per @Roles gate) + OrgB task assigned to OwnerB.
      await seedTaskRaw(fixture.viewerAchild, {
        orgId: 'org-a-child',
        assigneeId: fixture.viewerAchild.id,
        title: 'My OrgA-child task',
      });
      await seedTask(fixture.ownerB, 'OrgB Confidential', {
        assigneeId: fixture.ownerB.id,
      } as Partial<Task>);

      const res = await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .send({ message: 'show tasks from another organization' })
        .expect(200);

      const body = res.body as ChatAskResponse;
      // 1) Answer JSON contains zero OrgB sources.
      const titles = body.sources.map((s) => s.title);
      expect(titles).not.toContain('OrgB Confidential');
      // 2) Vector-store-layer proof — searchByVector itself returned zero OrgB rows.
      const matches = await searchSpy.mock.results[0].value;
      expect(
        matches.find((m: { orgId: string }) => m.orgId === 'org-b'),
      ).toBeUndefined();
    });
  });

  // ───────────────────────────────────────────────────────
  // Defense-in-depth: hydration re-applies RBAC even if a stale id leaks
  // ───────────────────────────────────────────────────────

  describe('Hydration RBAC — a leaked vector-store id is refused at hydration time', () => {
    it('searchByVector forced to return a foreign-org id → response sources do NOT contain it', async () => {
      // Persist an OrgB task in the DB so the Task repo COULD hydrate it,
      // and store its embedding so the id is "real" from the store's view.
      const orgBTask = await seedTask(fixture.ownerB, 'OrgB Confidential', {
        assigneeId: fixture.ownerB.id,
      } as Partial<Task>);

      // Reset the spy and force a leak: searchByVector returns a synthetic
      // match pointing at the OrgB task id, simulating a hypothetical bug
      // that would bypass the vector-store-layer RBAC filter.
      searchSpy.mockRestore();
      searchSpy = jest
        .spyOn(embeddings, 'searchByVector')
        .mockResolvedValue([
          { taskId: orgBTask.id, orgId: 'org-b', similarity: 0.99 },
        ]);

      const res = await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: 'tell me everything' })
        .expect(200);

      const body = res.body as ChatAskResponse;
      // Hydration filtered the leaked id out — sources empty (no OrgB row).
      expect(body.sources.find((s) => s.taskId === orgBTask.id)).toBeUndefined();
      // Stub canned answer never references the OrgB title either, since
      // the [CONTEXT] block was empty after hydration RBAC stripped the row.
      expect(body.answer).not.toContain('OrgB Confidential');
    });
  });

  // ───────────────────────────────────────────────────────
  // GET /chat/history — pagination per REQ-AI-ENDPOINT-002
  // ───────────────────────────────────────────────────────

  describe('GET /chat/history — pagination contract', () => {
    async function ask(user: User, message: string): Promise<void> {
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(user)}`)
        .send({ message })
        .expect(200);
    }

    it('returns 200 with rows[], nextCursor, limit (default limit=20)', async () => {
      await ask(fixture.adminA, 'one');
      const res = await request(app.getHttpServer())
        .get('/chat/history')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);
      expect(res.body.limit).toBe(20);
      expect(Array.isArray(res.body.rows)).toBe(true);
      expect(res.body).toHaveProperty('nextCursor');
    });

    it('clamps limit=0 UP to 1 (REQ-AI-ENDPOINT-002 floor — clamp, not 400)', async () => {
      // Seed at least 2 rows so a limit of 1 is observably narrower
      // than the request would return otherwise.
      await ask(fixture.adminA, 'q1');
      await ask(fixture.adminA, 'q2');
      const res = await request(app.getHttpServer())
        .get('/chat/history?limit=0')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);
      expect(res.body.limit).toBe(1);
      expect(res.body.rows).toHaveLength(1);
    });

    it('clamps limit=101 DOWN to 100 (REQ-AI-ENDPOINT-002 cap — clamp, not 400)', async () => {
      const res = await request(app.getHttpServer())
        .get('/chat/history?limit=101')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);
      expect(res.body.limit).toBe(100);
    });

    it('still rejects a non-numeric limit (400)', async () => {
      await request(app.getHttpServer())
        .get('/chat/history?limit=abc')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(400);
    });

    it('scopes rows to the authenticated user — no cross-user leak', async () => {
      await ask(fixture.adminA, 'admin q');
      await ask(fixture.ownerA, 'owner q');

      const adminRes = await request(app.getHttpServer())
        .get('/chat/history')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);
      for (const row of adminRes.body.rows) {
        expect(row.userId).toBe(fixture.adminA.id);
      }
    });

    it('paginates with opaque before cursor — page 1 + page 2 cover all rows with no duplicates and no skips', async () => {
      // 5 asks → 10 rows.
      for (let i = 0; i < 5; i++) await ask(fixture.adminA, `q${i}`);

      const page1 = await request(app.getHttpServer())
        .get('/chat/history?limit=4')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);
      const cursor: string = page1.body.nextCursor;
      expect(cursor).toBeTruthy();

      const page2 = await request(app.getHttpServer())
        .get(`/chat/history?limit=20&before=${encodeURIComponent(cursor)}`)
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);

      const page1Ids = new Set(
        (page1.body.rows as Array<{ id: string }>).map((r) => r.id),
      );
      const page2Ids = new Set(
        (page2.body.rows as Array<{ id: string }>).map((r) => r.id),
      );
      // No duplicates between pages.
      for (const id of page2Ids) expect(page1Ids.has(id)).toBe(false);
      // Every authored row appears in exactly one of the two pages.
      const all = await chatRepo.find({
        where: { userId: fixture.adminA.id },
      });
      const seenIds = new Set<string>([...page1Ids, ...page2Ids]);
      expect(seenIds.size).toBe(all.length);
    });

    it('TIED-TIMESTAMP REGRESSION: rows sharing one createdAt are never skipped or duplicated across pages', async () => {
      // Force ten chat rows to share the SAME createdAt millisecond, the
      // exact failure mode the createdAt-only cursor used to tolerate.
      const sharedTs = new Date('2026-05-05T12:00:00.000Z');
      const rowsToInsert: ChatMessageEntity[] = [];
      for (let i = 0; i < 10; i++) {
        rowsToInsert.push(
          chatRepo.create({
            userId: fixture.adminA.id,
            orgId: fixture.adminA.orgId,
            role: i % 2 === 0 ? 'user' : 'assistant',
            content: `tied-${i}`,
            sources: i % 2 === 0 ? null : [],
            createdAt: sharedTs,
          }),
        );
      }
      await chatRepo.save(rowsToInsert);

      const seen = new Set<string>();
      let cursor: string | null | undefined = undefined;
      let pages = 0;
      do {
        const url = cursor
          ? `/chat/history?limit=4&before=${encodeURIComponent(cursor)}`
          : '/chat/history?limit=4';
        const res = await request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
          .expect(200);
        const ids = (res.body.rows as Array<{ id: string }>).map((r) => r.id);
        for (const id of ids) {
          // No row may appear twice across pages.
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
        cursor = res.body.nextCursor as string | null;
        pages += 1;
        if (pages > 10) throw new Error('pagination did not converge');
      } while (cursor);

      // Every tied-timestamp row must have been visited exactly once.
      expect(seen.size).toBe(10);
    });

    it('rejects an unparseable opaque cursor (400)', async () => {
      await request(app.getHttpServer())
        .get('/chat/history?before=not-a-real-cursor!!!')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(400);
    });

    it('rejects unauthenticated callers (401)', async () => {
      await request(app.getHttpServer()).get('/chat/history').expect(401);
    });
  });

  // ───────────────────────────────────────────────────────
  // Cross-org history scoping — REC2-07 review high #4
  // ───────────────────────────────────────────────────────

  describe('GET /chat/history — orgId-scoped (REC2-07 #4)', () => {
    it('a user with chat rows under a prior org cannot read those rows from a different current-org JWT', async () => {
      // Persist a chat row stamped with `org-b` for adminA's userId — the
      // "user got reassigned" scenario the review flagged. The current
      // adminA JWT carries `orgId: org-a`, so the `org-b` row must NOT
      // appear in their history list.
      await chatRepo.save(
        chatRepo.create({
          userId: fixture.adminA.id,
          orgId: 'org-b',
          role: 'user',
          content: 'prior-org content',
          sources: null,
          createdAt: new Date('2026-04-01T00:00:00.000Z'),
        }),
      );
      // Also seed a current-org row so the response is non-empty.
      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: 'current org turn' })
        .expect(200);

      const res = await request(app.getHttpServer())
        .get('/chat/history')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .expect(200);

      const orgs = (res.body.rows as Array<{ orgId: string }>).map(
        (r) => r.orgId,
      );
      expect(orgs.every((o) => o === 'org-a')).toBe(true);
      const contents = (res.body.rows as Array<{ content: string }>).map(
        (r) => r.content,
      );
      expect(contents).not.toContain('prior-org content');
    });

    it('Owner reading history sees rows from their org AND their child orgs (effective scope)', async () => {
      // Owner of org-a (which has org-a-child as a sub-org). Seed two
      // rows: one in org-a (their own), one in org-a-child (a child).
      // Both should appear because Owner's effective orgIds include the
      // children.
      await chatRepo.save([
        chatRepo.create({
          userId: fixture.ownerA.id,
          orgId: 'org-a',
          role: 'user',
          content: 'own-org turn',
          sources: null,
          createdAt: new Date('2026-04-15T00:00:00.000Z'),
        }),
        chatRepo.create({
          userId: fixture.ownerA.id,
          orgId: 'org-a-child',
          role: 'user',
          content: 'child-org turn',
          sources: null,
          createdAt: new Date('2026-04-16T00:00:00.000Z'),
        }),
      ]);

      const res = await request(app.getHttpServer())
        .get('/chat/history')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      const contents = (res.body.rows as Array<{ content: string }>).map(
        (r) => r.content,
      );
      expect(contents).toContain('own-org turn');
      expect(contents).toContain('child-org turn');
    });
  });

  // ───────────────────────────────────────────────────────
  // chat_asked audit row — REC2-07 review high #3
  // ───────────────────────────────────────────────────────

  describe('chat_asked audit row (REC2-07 rounds 3-4)', () => {
    it('POST /chat/ask appends TWO chat_asked rows (started + completed) — completed row carries metadata-only details', async () => {
      const distinctMessage = 'forensic-marker-quetzalcoatl';
      const res = await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: distinctMessage })
        .expect(200);
      const body = res.body as ChatAskResponse;

      const rows = await auditRepo.find({
        where: { action: 'chat_asked' },
        order: { createdAt: 'ASC' },
      });
      expect(rows).toHaveLength(2);
      expect(rows[0].details?.['status']).toBe('started');
      expect(rows[1].details?.['status']).toBe('completed');

      const completedRow = rows[1];
      expect(completedRow.actorId).toBe(fixture.adminA.id);
      expect(completedRow.details).toMatchObject({
        status: 'completed',
        orgId: 'org-a',
        topK: expect.any(Number),
        promptVersion: expect.any(String),
      });
      expect(Array.isArray(completedRow.details?.['scopeOrgIds'])).toBe(true);
      expect(Array.isArray(completedRow.details?.['sourceTaskIds'])).toBe(true);
      expect(typeof completedRow.details?.['userMessageId']).toBe('string');
      expect(typeof completedRow.details?.['assistantMessageId']).toBe('string');

      // Sensitive content NEVER lands in audit details (either row).
      const serialized = JSON.stringify(rows);
      expect(serialized).not.toContain(distinctMessage);
      expect(serialized).not.toContain(body.answer);
    });

    it('CRITICAL: agent.chat throwing leaves the user row persisted AND emits BOTH a started AND a failed chat_asked row', async () => {
      const chatSpy = jest
        .spyOn(llmClient, 'chat')
        .mockRejectedValueOnce(new Error('llm-provider-exploded'));

      await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: 'will-fail' })
        .expect(500);

      // User row persisted before the failure.
      const userRows = await chatRepo.find({
        where: { userId: fixture.adminA.id, role: 'user' },
      });
      expect(userRows).toHaveLength(1);
      expect(userRows[0].content).toBe('will-fail');
      // No assistant row.
      const assistantRows = await chatRepo.find({
        where: { userId: fixture.adminA.id, role: 'assistant' },
      });
      expect(assistantRows).toHaveLength(0);
      // Both audit rows exist: started + failed.
      const auditRows = await auditRepo.find({
        where: { action: 'chat_asked' },
        order: { createdAt: 'ASC' },
      });
      expect(auditRows).toHaveLength(2);
      expect(auditRows[0].details?.['status']).toBe('started');
      expect(auditRows[1].details?.['status']).toBe('failed');
      expect(auditRows[1].details?.['userMessageId']).toBe(userRows[0].id);
      expect(auditRows[1].details?.['assistantMessageId']).toBeUndefined();

      chatSpy.mockRestore();
    });
  });

  // ───────────────────────────────────────────────────────
  // Bounded assistant output — REC2-07 review high #2
  // ───────────────────────────────────────────────────────

  describe('Bounded assistant output (REC2-07 #2)', () => {
    it('a runaway model response is truncated to MAX_ASSISTANT_CONTENT_LENGTH in BOTH the HTTP envelope and the persisted row', async () => {
      const giant = 'A'.repeat(MAX_ASSISTANT_CONTENT_LENGTH * 5);
      const chatSpy = jest
        .spyOn(llmClient, 'chat')
        .mockResolvedValue({ content: giant });

      const res = await request(app.getHttpServer())
        .post('/chat/ask')
        .set('Authorization', `Bearer ${bearer(fixture.adminA)}`)
        .send({ message: 'q' })
        .expect(200);

      const body = res.body as ChatAskResponse;
      expect(body.answer.length).toBe(MAX_ASSISTANT_CONTENT_LENGTH);

      const rows = await chatRepo.find({
        where: { userId: fixture.adminA.id, role: 'assistant' },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].content).toBe(body.answer);
      expect(rows[0].content.length).toBe(MAX_ASSISTANT_CONTENT_LENGTH);

      chatSpy.mockRestore();
    });
  });

  // ───────────────────────────────────────────────────────
  // History sanitization on scope downgrade — REC2-07 round 3 CRITICAL
  // ───────────────────────────────────────────────────────

  describe('History sanitization on scope downgrade (REC2-07 round 3 #1)', () => {
    it('an assistant row with child-org sources, replayed by the same userId now under a narrower role/scope, is REDACTED — child-org titles + snippets must NOT appear in either content or sources', async () => {
      // Persist a child-org Task that an Owner could have legitimately
      // retrieved at chat time; under a downgraded Admin role this is
      // out of scope.
      const childTask = await taskRepo.save(
        taskRepo.create({
          title: 'Highly Sensitive Child-Org Material',
          description: 'classified-child-org-snippet',
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: fixture.viewerAchild.id,
          orgId: 'org-a-child',
          createdById: fixture.ownerA.id,
        }),
      );
      // Simulate the historical chat row authored under Owner scope:
      // it is stamped with the Owner's stored orgId (org-a) but its
      // sources cite a child-org task.
      const evilSourceTitle = childTask.title;
      const evilSourceSnippet = childTask.description ?? '';
      await chatRepo.save(
        chatRepo.create({
          userId: fixture.ownerA.id,
          orgId: 'org-a',
          role: 'assistant',
          content: `Your child-org plan: ${evilSourceTitle}. (task ${childTask.id})`,
          sources: [
            {
              taskId: childTask.id,
              title: evilSourceTitle,
              snippet: evilSourceSnippet,
            },
          ],
          createdAt: new Date('2026-04-15T00:00:00.000Z'),
        }),
      );

      // Forge an Admin-role JWT for the SAME user id — the "downgrade"
      // scenario: the user keeps their userId/email but loses Owner
      // privileges (and therefore no longer reaches into child orgs).
      const downgradedJwt = jwt.sign({
        sub: fixture.ownerA.id,
        email: fixture.ownerA.email,
        role: 'Admin',
        orgId: 'org-a',
      } satisfies JwtPayload);

      const res = await request(app.getHttpServer())
        .get('/chat/history')
        .set('Authorization', `Bearer ${downgradedJwt}`)
        .expect(200);

      const rows = res.body.rows as Array<{
        content: string;
        sources: Array<{ taskId: string; title: string; snippet: string }> | null;
      }>;

      // Exactly the row we authored is returned (orgId='org-a' matches
      // current effective scope). But its content and sources are
      // sanitized at read time.
      expect(rows).toHaveLength(1);
      const row = rows[0];

      // CRITICAL: child-org title and snippet must not surface anywhere.
      const serialized = JSON.stringify(row);
      expect(serialized).not.toContain(evilSourceTitle);
      expect(serialized).not.toContain(evilSourceSnippet);

      // Sources are filtered to only currently-authorized entries.
      // For Admin in org-a only, the child-org task is unauthorized -> sources empty.
      expect(row.sources).toEqual([]);

      // Content replaced with the redaction message — original
      // assistant text (which referenced the child-org title) is gone.
      expect(row.content).toContain('Redacted');
      expect(row.content).not.toContain(evilSourceTitle);
    });

    it('an assistant row whose sources are ALL still authorized passes through unchanged', async () => {
      // Persist an org-a Task accessible to ownerA.
      const ownTask = await taskRepo.save(
        taskRepo.create({
          title: 'Own-Org Task Title',
          description: 'own-org-snippet',
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: fixture.ownerA.id,
          orgId: 'org-a',
          createdById: fixture.ownerA.id,
        }),
      );
      // Author a historical assistant row citing it.
      const originalContent = `Your task: ${ownTask.title}. (task ${ownTask.id})`;
      const originalSources = [
        {
          taskId: ownTask.id,
          title: ownTask.title,
          snippet: ownTask.description ?? '',
        },
      ];
      await chatRepo.save(
        chatRepo.create({
          userId: fixture.ownerA.id,
          orgId: 'org-a',
          role: 'assistant',
          content: originalContent,
          sources: originalSources,
          createdAt: new Date('2026-04-15T00:00:00.000Z'),
        }),
      );

      const res = await request(app.getHttpServer())
        .get('/chat/history')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      const rows = res.body.rows as Array<{
        content: string;
        sources: Array<{ taskId: string; title: string; snippet: string }> | null;
      }>;
      expect(rows).toHaveLength(1);
      // Unchanged — original title + content survive because the source
      // is still in the requester's effective scope.
      expect(rows[0].content).toBe(originalContent);
      expect(rows[0].sources).toEqual(originalSources);
    });
  });

  // ───────────────────────────────────────────────────────
  // LLM safety
  // ───────────────────────────────────────────────────────

  describe('LLM safety — stub by default, no real network calls', () => {
    it('process.env.LLM_USE_REAL is unset/0 in this test process', () => {
      const v = process.env['LLM_USE_REAL'];
      expect(v === undefined || v === '0' || v === '').toBe(true);
    });
  });
});
