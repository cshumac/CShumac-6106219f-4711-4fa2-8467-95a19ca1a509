import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  EMBEDDING_STORE,
  type EmbeddingMatch,
  type EmbeddingScope,
  type EmbeddingStore,
  LLM_CLIENT,
  StubLlmClient,
  type LlmClient,
} from '@turbo-vets-init/ai';
import { hashPassword } from '@turbo-vets-init/auth';
import {
  MAX_SEARCH_Q_LENGTH,
  type JwtPayload,
  type TaskSearchResult,
} from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { TaskEmbedding } from '../../embeddings/task-embedding.entity';
import { Organization } from '../../orgs/organization.entity';
import { User } from '../../users/user.entity';
import { Task } from '../task.entity';

interface SeededFixture {
  ownerA: User;
  adminAchild: User;
  viewerAchild: User;
  ownerB: User;
}

/**
 * HTTP integration coverage for issue 09 — `GET /tasks/search`.
 *
 *   - Defaults to StubLlmClient (LLM_USE_REAL unset) so zero network
 *     traffic leaves the box during the run.
 *   - Verifies the canonical 400 error bodies for `q`/`mode` validation.
 *   - Walks the Owner/Admin/Viewer scope matrix for both keyword and
 *     semantic modes against a single seeded corpus.
 *   - Confirms the AC contrast: keyword cannot match the OAuth task on
 *     "things related to authentication"; semantic, riding the embedding
 *     pipeline, surfaces it.
 */
describe('GET /tasks/search HTTP integration (issue 09)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let llm: LlmClient;
  let store: EmbeddingStore;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let embeddingRepo: Repository<TaskEmbedding>;
  let fixture: SeededFixture;

  // Seeded ids
  let oauthTaskId: string;
  let viewerOwnTaskId: string;
  let orgAChildSiblingTaskId: string;
  let orgBTaskId: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'tasks-search-int-secret';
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
    llm = moduleRef.get<LlmClient>(LLM_CLIENT);
    store = moduleRef.get<EmbeddingStore>(EMBEDDING_STORE);
    userRepo = moduleRef.get<Repository<User>>(getRepositoryToken(User));
    orgRepo = moduleRef.get<Repository<Organization>>(
      getRepositoryToken(Organization),
    );
    taskRepo = moduleRef.get<Repository<Task>>(getRepositoryToken(Task));
    embeddingRepo = moduleRef.get<Repository<TaskEmbedding>>(
      getRepositoryToken(TaskEmbedding),
    );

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
    const [ownerA, adminAchild, viewerAchild, ownerB] = await userRepo.save([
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
        email: 'owner@b.org',
        passwordHash: pwHash,
        role: 'Owner',
        orgId: 'org-b',
      }),
    ]);
    fixture = { ownerA, adminAchild, viewerAchild, ownerB };
  });

  afterAll(async () => {
    await app?.close();
  });

  /**
   * Re-seed the corpus per test through HTTP so the embedding pipeline
   * runs end-to-end. The before-each clears the DB entirely (tasks +
   * embeddings) and re-hydrates the in-memory mirror via
   * `DbBackedVectorStore`'s onModuleInit hook.
   */
  beforeEach(async () => {
    await embeddingRepo.clear();
    await taskRepo.clear();
    type Hydratable = {
      onModuleInit: () => Promise<void>;
      clearMirror: () => void;
    };
    const hydratable = store as unknown as Hydratable;
    hydratable.clearMirror();
    await hydratable.onModuleInit();

    // Seed via the API so embeddings are produced through the same path
    // production uses (TaskService.create → EmbeddingIndexService.indexTask).
    const oauth = await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
      .send({
        title: 'Fix OAuth redirect bug',
        description: 'Login flow returns to wrong route',
      })
      .expect(201);
    oauthTaskId = oauth.body.id;

    const viewerOwn = await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
      .send({
        title: 'Update viewer dashboard layout',
        description: 'Tweak grid for the viewer in OrgA-child',
        assigneeId: fixture.viewerAchild.id,
      })
      .expect(201);
    viewerOwnTaskId = viewerOwn.body.id;

    const sibling = await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
      .send({
        title: 'Sibling-only task in OrgA-child',
        description: 'Not assigned to the viewer',
      })
      .expect(201);
    orgAChildSiblingTaskId = sibling.body.id;

    const orgB = await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${bearer(fixture.ownerB)}`)
      .send({
        title: 'OrgB confidential authentication rotation',
        description: 'OrgB-only — must never appear in OrgA results',
      })
      .expect(201);
    orgBTaskId = orgB.body.id;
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

  function results(body: unknown): TaskSearchResult[] {
    return body as TaskSearchResult[];
  }

  it('default LLM binding is StubLlmClient — LLM_USE_REAL is unset, no network calls escape', () => {
    expect(llm).toBeInstanceOf(StubLlmClient);
    const v = process.env['LLM_USE_REAL'];
    expect(v === undefined || v === '0' || v === '').toBe(true);
  });

  // ---------- 400 boundary errors ----------

  describe('querystring validation', () => {
    it('returns 400 {error:"q_required"} when q is missing', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(400);
      expect(res.body).toEqual({ error: 'q_required' });
    });

    it('returns 400 {error:"q_required"} when q is empty / whitespace-only', async () => {
      for (const q of ['', '   ', '\t']) {
        const res = await request(app.getHttpServer())
          .get('/tasks/search')
          .query({ q })
          .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
          .expect(400);
        expect(res.body).toEqual({ error: 'q_required' });
      }
    });

    it('returns 400 {error:"invalid_mode", allowed:["keyword","semantic"]} when mode is unknown', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'auth', mode: 'fuzzy' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(400);
      expect(res.body).toEqual({
        error: 'invalid_mode',
        allowed: ['keyword', 'semantic'],
      });
    });

    it(`returns 400 {error:"q_too_long", max:${MAX_SEARCH_Q_LENGTH}} when q exceeds the cap`, async () => {
      const huge = 'a'.repeat(MAX_SEARCH_Q_LENGTH + 1);
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: huge })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(400);
      expect(res.body).toEqual({
        error: 'q_too_long',
        max: MAX_SEARCH_Q_LENGTH,
      });
    });

    it(`accepts q at exactly the cap (length === ${MAX_SEARCH_Q_LENGTH})`, async () => {
      const atCap = 'a'.repeat(MAX_SEARCH_Q_LENGTH);
      await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: atCap })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
    });

    it('returns 401 when no Authorization header is present (auth fires before validation)', async () => {
      await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'auth' })
        .expect(401);
    });
  });

  // ---------- keyword vs semantic AC contrast ----------

  describe('AC: keyword no-hit vs semantic hit on phrase that lacks literal keyword', () => {
    it('keyword search for "things related to authentication" finds nothing (no LIKE match on title/description)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'things related to authentication', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(oauthTaskId);
    });

    it('semantic search for the same phrase surfaces the OAuth task with a numeric similarity score', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'things related to authentication', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const list = results(res.body);
      const hit = list.find((r) => r.id === oauthTaskId);
      if (!hit) throw new Error('expected OAuth task in semantic results');
      expect(typeof hit.score).toBe('number');
      expect(hit.mode).toBe('semantic');
    });

    it('keyword default mode (mode unspecified) behaves identically to mode=keyword', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'OAuth' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const list = results(res.body);
      const hit = list.find((r) => r.id === oauthTaskId);
      if (!hit) throw new Error('expected OAuth task in keyword results');
      expect(hit.mode).toBe('keyword');
      expect(hit.score).toBe(1);
    });
  });

  // ---------- RBAC matrix ----------

  describe('RBAC scope — keyword mode', () => {
    it('Owner of OrgA: keyword "authentication" never returns OrgB tasks (foreign-org isolation)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(orgBTaskId);
    });

    it('Admin of OrgA-child: keyword search is scoped to own org, parent-org tasks NOT included', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'OAuth', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      // The OAuth task lives in OrgA (parent), so Admin-of-child should not see it
      expect(ids).not.toContain(oauthTaskId);
    });

    it('Viewer of OrgA-child: keyword search returns only assignee=userId tasks', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'viewer', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).toContain(viewerOwnTaskId);
      expect(ids).not.toContain(orgAChildSiblingTaskId);
    });
  });

  describe('RBAC scope — semantic mode', () => {
    it('Owner of OrgA: semantic "authentication rotation" never returns OrgB tasks even though the OrgB task title literally contains the phrase', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication rotation', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(orgBTaskId);
    });

    it('Admin of OrgA-child: semantic search returns own-org-only matches', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(oauthTaskId); // OrgA parent — out of scope
      expect(ids).not.toContain(orgBTaskId); // foreign org
    });

    it('Viewer of OrgA-child: semantic search returns only assignee=userId tasks', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'dashboard layout', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(orgAChildSiblingTaskId);
      // viewerOwnTaskId is the only result type the Viewer is permitted to see
      for (const r of results(res.body)) {
        expect(r.id).toBe(viewerOwnTaskId);
      }
    });
  });

  // ---------- forced vector-id leak hydration defense ----------

  describe('forced vector-id leak hydration defense', () => {
    let mirror: ReturnType<typeof spyOnSearchByVector>;
    afterEach(() => {
      mirror?.restore();
    });

    it('even if the vector store returns a foreign-org match, the controller does NOT surface it (hydration re-applies scope)', async () => {
      mirror = spyOnSearchByVector(
        store,
        async (): Promise<EmbeddingMatch[]> => [
          { taskId: orgBTaskId, orgId: 'org-b', similarity: 0.99 },
        ],
      );

      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(orgBTaskId);
    });

    it('vector match for a stale taskId not in the DB is dropped silently', async () => {
      mirror = spyOnSearchByVector(
        store,
        async (): Promise<EmbeddingMatch[]> => [
          { taskId: 'nonexistent-id', orgId: 'org-a', similarity: 0.99 },
          { taskId: oauthTaskId, orgId: 'org-a', similarity: 0.5 },
        ],
      );

      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);

      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain('nonexistent-id');
      expect(ids).toContain(oauthTaskId);
    });
  });

  // ---------- LIKE wildcard escape against real SQLite ----------

  describe('keyword-mode LIKE escape — real SQLite ESCAPE clause behavior', () => {
    let percentTaskId: string;
    let underscoreTaskId: string;
    let plainTaskId: string;

    beforeEach(async () => {
      // Seed three OrgA tasks with shapes that exercise each escape path.
      const percent = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: '100% completion metric', description: null })
        .expect(201);
      percentTaskId = percent.body.id;

      const underscore = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          title: 'snake_case lint rule',
          description: 'Style guide cleanup',
        })
        .expect(201);
      underscoreTaskId = underscore.body.id;

      const plain = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({
          title: '1000 something else',
          description: 'snakeXcase variant',
        })
        .expect(201);
      plainTaskId = plain.body.id;
    });

    it('searching the literal "%" returns the task containing it AND does NOT broadly match unrelated rows', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: '%', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);

      // The 100% task literally contains the percent character — must surface
      expect(ids).toContain(percentTaskId);
      // The plain "1000 something" row has no literal % — must NOT surface
      expect(ids).not.toContain(plainTaskId);
    });

    it('searching the literal "_" returns the task containing it AND does NOT match arbitrary single-char positions', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: '_', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);

      // snake_case literally contains the underscore — must surface
      expect(ids).toContain(underscoreTaskId);
      // Without ESCAPE, SQLite would treat `_` as "any single char" and match
      // every row. With ESCAPE '\\' active, "snakeXcase" must NOT surface.
      expect(ids).not.toContain(plainTaskId);
    });

    it('searching "100%" matches the task whose title literally contains "100%" but not "1000 something"', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: '100%', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);

      expect(ids).toContain(percentTaskId);
      expect(ids).not.toContain(plainTaskId); // "1000" is NOT a literal "100%"
    });
  });

  // ---------- Viewer foreign-org-assignee defense-in-depth ----------

  describe('Viewer keyword path: defense-in-depth against foreign-org assignee disclosure', () => {
    let foreignAssignedTaskId: string;

    beforeEach(async () => {
      // Seed a legacy/corrupt row directly: current writes reject this
      // assignee/org mismatch, but search still needs a defense-in-depth
      // leak test for pre-existing bad data.
      const title = 'OrgB foreign authentication task';
      const description =
        'Should not surface for the OrgA-child Viewer despite assignment';
      const seed = await taskRepo.save(
        taskRepo.create({
          title,
          description,
          category: null,
          priority: null,
          tags: [],
          estimatedEffort: null,
          status: 'todo',
          assigneeId: fixture.viewerAchild.id,
          orgId: 'org-b',
          createdById: fixture.ownerB.id,
        }),
      );
      await store.upsert({
        taskId: seed.id,
        orgId: seed.orgId,
        role: fixture.ownerB.role,
        assigneeId: seed.assigneeId,
        vector: await llm.embed(`${title}\n${description}`),
      });
      foreignAssignedTaskId = seed.id;
    });

    it('keyword search by the OrgA-child Viewer does NOT surface a foreign-org task even when assigneeId matches', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication', mode: 'keyword' })
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(foreignAssignedTaskId);
    });

    it('semantic search by the same Viewer does NOT surface the foreign-org assigned task either (existing semantic hydration defense)', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks/search')
        .query({ q: 'authentication', mode: 'semantic' })
        .set('Authorization', `Bearer ${bearer(fixture.viewerAchild)}`)
        .expect(200);
      const ids = results(res.body).map((r) => r.id);
      expect(ids).not.toContain(foreignAssignedTaskId);
    });
  });
});

/**
 * Replace `EmbeddingStore.searchByVector` with a custom implementation
 * for the duration of one test. Returns a `restore()` handle that puts
 * the original method back. Avoids constructing a side-stepped DI tree
 * just to swap one method on the live store. The impl is typed as a
 * variadic thunk so callers can omit unused args without a lint warning.
 */
function spyOnSearchByVector(
  store: EmbeddingStore,
  impl: (
    ...args: [number[], EmbeddingScope, number]
  ) => Promise<EmbeddingMatch[]>,
): { restore: () => void } {
  const original = store.searchByVector.bind(store);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (store as any).searchByVector = impl;
  return {
    restore: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).searchByVector = original;
    },
  };
}
