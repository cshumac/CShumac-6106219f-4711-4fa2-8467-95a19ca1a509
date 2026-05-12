import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  EMBEDDING_STORE,
  EmbeddingIndexService,
  type EmbeddingStore,
  LLM_CLIENT,
  StubLlmClient,
  type LlmClient,
} from '@turbo-vets-init/ai';
import { hashPassword } from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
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
 * HTTP integration coverage for issue 06's "wire EmbeddingIndexService into
 * TaskService" contract. Every test runs against `StubLlmClient` (the
 * default — `LLM_USE_REAL` is unset). The DB and in-memory mirror are both
 * checked because the AC requires a TaskEmbedding ROW alongside the
 * vector-store entry.
 */
describe('Tasks → embeddings HTTP integration (issue 06)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let llm: LlmClient;
  let store: EmbeddingStore;
  let embeddings: EmbeddingIndexService;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let embeddingRepo: Repository<TaskEmbedding>;
  let fixture: SeededFixture;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'embeddings-int-secret';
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
    embeddings = moduleRef.get(EmbeddingIndexService);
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

  beforeEach(async () => {
    // Clean slate per test — both DB rows and in-memory mirror.
    await embeddingRepo.clear();
    await taskRepo.clear();
    // Reset the in-memory mirror by re-hydrating from the now-empty table.
    type Hydratable = { onModuleInit: () => Promise<void>; clearMirror: () => void };
    const hydratable = store as unknown as Hydratable;
    hydratable.clearMirror();
    await hydratable.onModuleInit();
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

  it('default LLM binding under test is StubLlmClient (no real OpenAI calls escape)', () => {
    expect(llm).toBeInstanceOf(StubLlmClient);
    const v = process.env['LLM_USE_REAL'];
    expect(v === undefined || v === '0' || v === '').toBe(true);
  });

  describe('POST /tasks → indexTask runs after the DB write', () => {
    it('creates a TaskEmbedding row with {taskId, orgId, role, assigneeId, vector} matching the new task', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Index me', description: 'For RAG retrieval' })
        .expect(201);

      const taskId = res.body.id as string;

      const dbRow = await embeddingRepo.findOne({ where: { taskId } });
      expect(dbRow).not.toBeNull();
      expect(dbRow?.orgId).toBe('org-a');
      expect(dbRow?.role).toBe('Owner');
      expect(Array.isArray(dbRow?.vector)).toBe(true);
      expect(dbRow?.vector?.length).toBe(1536);

      const memList = await store.list();
      expect(memList.find((r) => r.taskId === taskId)).toBeDefined();
    });

    it('the embedding metadata reflects the assigneeId (used for the Viewer filter)', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({ title: 'Assigned', assigneeId: fixture.viewerAchild.id })
        .expect(201);
      const taskId = res.body.id as string;

      const dbRow = await embeddingRepo.findOne({ where: { taskId } });
      expect(dbRow?.assigneeId).toBe(fixture.viewerAchild.id);
    });

    it('the persisted embedding stores the creator role at write time', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({ title: 'Created by Admin' })
        .expect(201);
      const dbRow = await embeddingRepo.findOne({ where: { taskId: res.body.id } });
      expect(dbRow?.role).toBe('Admin');
    });
  });

  describe('PUT /tasks/:id → re-indexes (replace, never duplicate)', () => {
    it('updating the title produces ONE row keyed by taskId, with a vector different from the original', async () => {
      const created = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Original title' })
        .expect(201);
      const taskId = created.body.id as string;

      const before = await embeddingRepo.findOne({ where: { taskId } });
      if (!before) throw new Error('seed invariant: index missing after POST');
      const vectorBefore = before.vector;

      await request(app.getHttpServer())
        .put(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Renamed title (different content)' })
        .expect(200);

      const after = await embeddingRepo.find({ where: { taskId } });
      expect(after).toHaveLength(1);
      expect(after[0].vector).not.toEqual(vectorBefore);
    });
  });

  describe('DELETE /tasks/:id → unindexTask removes from both stores', () => {
    it('removes the TaskEmbedding row AND the in-memory mirror entry', async () => {
      const created = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'Soon to be deleted' })
        .expect(201);
      const taskId = created.body.id as string;

      expect(await embeddingRepo.findOne({ where: { taskId } })).not.toBeNull();
      expect((await store.list()).find((r) => r.taskId === taskId)).toBeDefined();

      await request(app.getHttpServer())
        .delete(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .expect(204);

      expect(await embeddingRepo.findOne({ where: { taskId } })).toBeNull();
      expect(
        (await store.list()).find((r) => r.taskId === taskId),
      ).toBeUndefined();
    });
  });

  describe('RBAC retrieval — searchByVector applies the org+role filter at the store layer', () => {
    it('Owner of OrgA does not see OrgB tasks even when querying with the OrgB task vector (foreign-org leak guard)', async () => {
      const aRes = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerA)}`)
        .send({ title: 'OrgA public-ish task' })
        .expect(201);
      const bRes = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.ownerB)}`)
        .send({ title: 'OrgB confidential task' })
        .expect(201);

      const orgBRow = await embeddingRepo.findOne({
        where: { taskId: bRes.body.id },
      });
      if (!orgBRow) throw new Error('seed invariant: OrgB task not indexed');
      const orgBVector = orgBRow.vector;

      const matches = await embeddings.searchByVector(orgBVector, {
        orgIds: ['org-a', 'org-a-child'],
        role: 'Owner',
        userId: fixture.ownerA.id,
      });

      expect(matches.find((m) => m.taskId === bRes.body.id)).toBeUndefined();
      expect(matches.find((m) => m.orgId === 'org-b')).toBeUndefined();
      // sanity: the Owner CAN see their own org task
      expect(matches.find((m) => m.taskId === aRes.body.id)).toBeDefined();
    });

    it('Viewer is restricted to assignee=userId — does not see teammate tasks even within the same org', async () => {
      // Admin in org-a-child creates two tasks: one assigned to Viewer, one to a different user.
      const assigned = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({
          title: 'Assigned to viewer',
          assigneeId: fixture.viewerAchild.id,
        })
        .expect(201);
      const otherUser = await userRepo.save(
        userRepo.create({
          email: 'other@a-child.org',
          passwordHash: await hashPassword('pw'),
          role: 'Viewer',
          orgId: 'org-a-child',
        }),
      );
      const someoneElses = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${bearer(fixture.adminAchild)}`)
        .send({
          title: 'Assigned to someone else',
          assigneeId: otherUser.id,
        })
        .expect(201);

      const probe = await llm.embed('viewer scoped query');
      const matches = await embeddings.searchByVector(probe, {
        orgIds: ['org-a-child'],
        role: 'Viewer',
        userId: fixture.viewerAchild.id,
      });

      const ids = matches.map((m) => m.taskId);
      expect(ids).toContain(assigned.body.id);
      expect(ids).not.toContain(someoneElses.body.id);
    });
  });
});
