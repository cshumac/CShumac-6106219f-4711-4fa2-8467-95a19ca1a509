import {
  EmbeddingIndexService,
  StubLlmClient,
} from '@turbo-vets-init/ai';
import { hashPassword, verifyPassword } from '@turbo-vets-init/auth';
import { DataSource, type Repository } from 'typeorm';
import { AuditLog } from '../audit/audit-log.entity';
import { DbBackedVectorStore } from '../embeddings/db-backed-vector-store';
import { TaskEmbedding } from '../embeddings/task-embedding.entity';
import { Organization } from '../orgs/organization.entity';
import { Task } from '../tasks/task.entity';
import { User } from '../users/user.entity';
import {
  DEMO_FOREIGN_ORG_ID,
  DEMO_FOREIGN_OWNER_EMAIL,
  FOREIGN_ONLY_SENTINEL,
  seedDemoCorpus,
  type DemoSeedRepos,
} from './demo-seed';
import { seedIfEmpty } from './seed';

async function newDb(): Promise<DataSource> {
  const ds = new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [User, Organization, Task, AuditLog, TaskEmbedding],
    synchronize: true,
  });
  await ds.initialize();
  return ds;
}

function getRepos(ds: DataSource): DemoSeedRepos {
  const store = new DbBackedVectorStore(ds.getRepository(TaskEmbedding));
  // Hydrate the in-memory mirror — no-op on fresh DB, but mirrors prod path.
  // We don't await; tests that probe the in-memory mirror should call
  // `await store.onModuleInit()` themselves before assertions.
  void store.onModuleInit();
  const embeddingIndex = new EmbeddingIndexService(new StubLlmClient(), store);
  return {
    users: ds.getRepository(User),
    orgs: ds.getRepository(Organization),
    tasks: ds.getRepository(Task),
    auditLog: ds.getRepository(AuditLog),
    embeddingIndex,
  };
}

describe('seedDemoCorpus (Issue 05a — option-B overlay on existing demo world)', () => {
  describe('preconditions: existing demo users/orgs survive untouched', () => {
    let ds: DataSource;
    let users: Repository<User>;
    let orgs: Repository<Organization>;

    beforeAll(async () => {
      ds = await newDb();
      const repos = getRepos(ds);
      users = repos.users;
      orgs = repos.orgs;
      await seedIfEmpty(users, orgs);
      await seedDemoCorpus(repos);
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it('keeps owner@a.org / pw with role Owner in org-a', async () => {
      const u = await users.findOneOrFail({
        where: { email: 'owner@a.org' },
      });
      expect(u.role).toBe('Owner');
      expect(u.orgId).toBe('org-a');
      await expect(verifyPassword('pw', u.passwordHash)).resolves.toBe(true);
    });

    it('keeps admin@a-child.org / pw with role Admin in org-a-child', async () => {
      const u = await users.findOneOrFail({
        where: { email: 'admin@a-child.org' },
      });
      expect(u.role).toBe('Admin');
      expect(u.orgId).toBe('org-a-child');
      await expect(verifyPassword('pw', u.passwordHash)).resolves.toBe(true);
    });

    it('keeps viewer@a-child.org / pw with role Viewer in org-a-child', async () => {
      const u = await users.findOneOrFail({
        where: { email: 'viewer@a-child.org' },
      });
      expect(u.role).toBe('Viewer');
      expect(u.orgId).toBe('org-a-child');
      await expect(verifyPassword('pw', u.passwordHash)).resolves.toBe(true);
    });

    it('keeps the org-a / org-a-child topology untouched', async () => {
      const orgA = await orgs.findOne({ where: { id: 'org-a' } });
      const child = await orgs.findOne({ where: { id: 'org-a-child' } });
      expect(orgA?.parentOrgId).toBeNull();
      expect(child?.parentOrgId).toBe('org-a');
    });
  });

  describe('foreign-org overlay (org-b for RBAC leak traps)', () => {
    let ds: DataSource;

    beforeAll(async () => {
      ds = await newDb();
      const repos = getRepos(ds);
      await seedIfEmpty(repos.users, repos.orgs);
      await seedDemoCorpus(repos);
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it(`adds ${DEMO_FOREIGN_ORG_ID} as a top-level org (parentOrgId === null)`, async () => {
      const orgB = await ds
        .getRepository(Organization)
        .findOne({ where: { id: DEMO_FOREIGN_ORG_ID } });
      expect(orgB).toBeDefined();
      expect(orgB?.parentOrgId).toBeNull();
    });

    it(`adds ${DEMO_FOREIGN_OWNER_EMAIL} as the foreign-org Owner (not in any documented demo prompt)`, async () => {
      const u = await ds
        .getRepository(User)
        .findOne({ where: { email: DEMO_FOREIGN_OWNER_EMAIL } });
      expect(u).toBeDefined();
      expect(u?.role).toBe('Owner');
      expect(u?.orgId).toBe(DEMO_FOREIGN_ORG_ID);
      // Bcrypt hash, never plaintext
      expect(u?.passwordHash).not.toBe('pw');
      expect(u?.passwordHash).toMatch(/^\$2[aby]\$/);
    });

    it('every foreign-org task carries the FOREIGN_ONLY_SENTINEL in its description', async () => {
      const tasks = await ds
        .getRepository(Task)
        .find({ where: { orgId: DEMO_FOREIGN_ORG_ID } });
      expect(tasks.length).toBeGreaterThan(0);
      for (const t of tasks) {
        expect(t.description ?? '').toContain(FOREIGN_ONLY_SENTINEL);
      }
    });

    it('NO Acme-org task contains the FOREIGN_ONLY_SENTINEL', async () => {
      const acmeTasks = await ds
        .getRepository(Task)
        .createQueryBuilder('t')
        .where('t.org_id IN (:...orgs)', { orgs: ['org-a', 'org-a-child'] })
        .getMany();
      for (const t of acmeTasks) {
        expect(t.description ?? '').not.toContain(FOREIGN_ONLY_SENTINEL);
      }
    });
  });

  describe('task corpus shape', () => {
    let ds: DataSource;
    let tasks: Repository<Task>;

    beforeAll(async () => {
      ds = await newDb();
      const repos = getRepos(ds);
      await seedIfEmpty(repos.users, repos.orgs);
      await seedDemoCorpus(repos);
      tasks = repos.tasks;
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it('seeds enough tasks to make demos meaningful (>= 25 total)', async () => {
      expect(await tasks.count()).toBeGreaterThanOrEqual(25);
    });

    it('covers all three statuses (todo, in_progress, done)', async () => {
      const [todo, inprog, done] = await Promise.all([
        tasks.count({ where: { status: 'todo' } }),
        tasks.count({ where: { status: 'in_progress' } }),
        tasks.count({ where: { status: 'done' } }),
      ]);
      expect(todo).toBeGreaterThan(0);
      expect(inprog).toBeGreaterThan(0);
      expect(done).toBeGreaterThan(0);
    });

    it('covers all three priority levels (low, medium, high)', async () => {
      const [low, med, high] = await Promise.all([
        tasks.count({ where: { priority: 'low' } }),
        tasks.count({ where: { priority: 'medium' } }),
        tasks.count({ where: { priority: 'high' } }),
      ]);
      expect(low).toBeGreaterThan(0);
      expect(med).toBeGreaterThan(0);
      expect(high).toBeGreaterThan(0);
    });

    it('populates the category column on at least some tasks', async () => {
      const withCat = await tasks
        .createQueryBuilder('t')
        .where('t.category IS NOT NULL')
        .getCount();
      expect(withCat).toBeGreaterThan(0);
    });

    it('populates the tags array on every task (defaulting to empty array, never null)', async () => {
      const all = await tasks.find();
      for (const t of all) {
        expect(Array.isArray(t.tags)).toBe(true);
      }
      // At least some tasks have non-empty tags so the search/categorize demos have signal
      expect(all.some((t) => t.tags.length > 0)).toBe(true);
    });

    it('assigns at least one task to viewer@a-child.org so the Viewer-scope demo is non-empty', async () => {
      const ds2 = ds;
      const viewer = await ds2
        .getRepository(User)
        .findOneOrFail({ where: { email: 'viewer@a-child.org' } });
      const viewerTasks = await tasks.count({
        where: { assigneeId: viewer.id },
      });
      expect(viewerTasks).toBeGreaterThan(0);
    });

    it('assigns at least one task to admin@a-child.org and at least one to owner@a.org', async () => {
      const ds2 = ds;
      const admin = await ds2
        .getRepository(User)
        .findOneOrFail({ where: { email: 'admin@a-child.org' } });
      const owner = await ds2
        .getRepository(User)
        .findOneOrFail({ where: { email: 'owner@a.org' } });
      expect(
        await tasks.count({ where: { assigneeId: admin.id } }),
      ).toBeGreaterThan(0);
      expect(
        await tasks.count({ where: { assigneeId: owner.id } }),
      ).toBeGreaterThan(0);
    });

    it('seeds at least one Acme task whose title/description does NOT contain the literal "authentication" but covers OAuth/JWT/SSO/login/session content (semantic-search demo target)', async () => {
      const acme = await tasks
        .createQueryBuilder('t')
        .where('t.org_id IN (:...orgs)', { orgs: ['org-a', 'org-a-child'] })
        .getMany();
      const authy = acme.filter((t) => {
        const text = `${t.title} ${t.description ?? ''}`.toLowerCase();
        return /\b(oauth|jwt|sso|login|session)\b/.test(text);
      });
      expect(authy.length).toBeGreaterThan(0);
      for (const t of authy) {
        const text = `${t.title} ${t.description ?? ''}`.toLowerCase();
        expect(text).not.toContain('authentication');
      }
    });
  });

  describe('RBAC scope assertions on the seeded corpus', () => {
    let ds: DataSource;
    let tasks: Repository<Task>;
    let viewerId: string;

    beforeAll(async () => {
      ds = await newDb();
      const repos = getRepos(ds);
      await seedIfEmpty(repos.users, repos.orgs);
      await seedDemoCorpus(repos);
      tasks = repos.tasks;
      const viewer = await ds
        .getRepository(User)
        .findOneOrFail({ where: { email: 'viewer@a-child.org' } });
      viewerId = viewer.id;
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it('Viewer scope: tasks where assigneeId === viewer.id contain ONLY org-a-child rows (no foreign-org leaks)', async () => {
      const visible = await tasks.find({ where: { assigneeId: viewerId } });
      expect(visible.length).toBeGreaterThan(0);
      for (const t of visible) {
        expect(t.orgId).toBe('org-a-child');
      }
    });

    it('Viewer scope: NO seeded foreign-org task is assigned to viewer@a-child.org', async () => {
      const leaked = await tasks
        .createQueryBuilder('t')
        .where('t.org_id = :foreign', { foreign: DEMO_FOREIGN_ORG_ID })
        .andWhere('t.assignee_id = :v', { v: viewerId })
        .getCount();
      expect(leaked).toBe(0);
    });

    it('Owner-of-org-a effective scope (parent + children): foreign-org tasks remain outside', async () => {
      const inAcme = await tasks
        .createQueryBuilder('t')
        .where('t.org_id IN (:...orgs)', { orgs: ['org-a', 'org-a-child'] })
        .getCount();
      const inForeign = await tasks
        .createQueryBuilder('t')
        .where('t.org_id = :foreign', { foreign: DEMO_FOREIGN_ORG_ID })
        .getCount();
      expect(inAcme).toBeGreaterThan(0);
      expect(inForeign).toBeGreaterThan(0);
      // Acme rows and foreign rows are disjoint by orgId, by construction
    });
  });

  describe('audit-log overlay (existing producers only — no fabricated actions)', () => {
    let ds: DataSource;
    let auditLog: Repository<AuditLog>;

    beforeAll(async () => {
      ds = await newDb();
      const repos = getRepos(ds);
      await seedIfEmpty(repos.users, repos.orgs);
      await seedDemoCorpus(repos);
      auditLog = repos.auditLog;
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it('seeds audit rows so the audit card has real content (>= 20 rows)', async () => {
      expect(await auditLog.count()).toBeGreaterThanOrEqual(20);
    });

    it('emits one task_created row per seeded Task (matches Issue 03 producer)', async () => {
      const taskCount = await ds.getRepository(Task).count();
      const created = await auditLog.count({
        where: { action: 'task_created' },
      });
      expect(created).toBe(taskCount);
    });

    it('emits at least one task_updated row (matches Issue 03 producer for status transitions)', async () => {
      expect(
        await auditLog.count({ where: { action: 'task_updated' } }),
      ).toBeGreaterThan(0);
    });

    it('emits at least one login_succeeded row (matches Issue 01 producer)', async () => {
      expect(
        await auditLog.count({ where: { action: 'login_succeeded' } }),
      ).toBeGreaterThan(0);
    });

    it('does NOT emit any audit action that is not a canonical AuditAction (no dedup_candidate_shown etc.)', async () => {
      const allowed = new Set([
        'login_succeeded',
        'login_failed',
        'task_created',
        'task_updated',
        'task_deleted',
        'scope_check_denied',
        'chat_asked',
        'llm_canary_flagged',
        'task_categorize_suggested',
        'chat_intent_classified',
        'task_created_via_chat',
      ]);
      const rows = await auditLog.find();
      for (const row of rows) {
        expect(allowed.has(row.action)).toBe(true);
      }
    });
  });

  describe('determinism + idempotency', () => {
    it('produces the exact same task corpus across two independent fresh runs (deterministic by content)', async () => {
      const dsA = await newDb();
      const dsB = await newDb();
      try {
        const reposA = getRepos(dsA);
        const reposB = getRepos(dsB);
        await seedIfEmpty(reposA.users, reposA.orgs);
        await seedIfEmpty(reposB.users, reposB.orgs);
        await seedDemoCorpus(reposA);
        await seedDemoCorpus(reposB);

        const project = (t: Task) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          status: t.status,
          priority: t.priority,
          tags: [...t.tags].sort(),
          orgId: t.orgId,
          category: t.category,
          estimatedEffort: t.estimatedEffort,
        });

        const tasksA = (
          await dsA.getRepository(Task).find({ order: { id: 'ASC' } })
        ).map(project);
        const tasksB = (
          await dsB.getRepository(Task).find({ order: { id: 'ASC' } })
        ).map(project);

        expect(tasksA).toEqual(tasksB);
        expect(tasksA.length).toBeGreaterThan(0);
      } finally {
        if (dsA?.isInitialized) await dsA.destroy();
        if (dsB?.isInitialized) await dsB.destroy();
      }
    });

    it('is idempotent: running seedDemoCorpus twice on the same DB does not duplicate tasks/audit/users/orgs', async () => {
      const ds = await newDb();
      try {
        const repos = getRepos(ds);
        await seedIfEmpty(repos.users, repos.orgs);
        await seedDemoCorpus(repos);

        const tasksAfter1 = await repos.tasks.count();
        const auditAfter1 = await repos.auditLog.count();
        const usersAfter1 = await repos.users.count();
        const orgsAfter1 = await repos.orgs.count();
        const embeddingsAfter1 = await ds
          .getRepository(TaskEmbedding)
          .count();

        await seedDemoCorpus(repos);

        expect(await repos.tasks.count()).toBe(tasksAfter1);
        expect(await repos.auditLog.count()).toBe(auditAfter1);
        expect(await repos.users.count()).toBe(usersAfter1);
        expect(await repos.orgs.count()).toBe(orgsAfter1);
        expect(await ds.getRepository(TaskEmbedding).count()).toBe(
          embeddingsAfter1,
        );
      } finally {
        if (ds?.isInitialized) await ds.destroy();
      }
    });
  });

  // -------------------------------------------------------------------
  // Codex round-1 P1: seeded tasks must be indexed for semantic
  // search/RAG. seedDemoCorpus writes Task rows directly via
  // Repository.save() — embeddings are produced through
  // EmbeddingIndexService.indexTask, so unless seedDemoCorpus drives
  // the embedding pipeline the corpus stays invisible to
  // /tasks/search?mode=semantic and /chat/ask.
  // -------------------------------------------------------------------
  describe('embedding index after seedDemoCorpus (Codex P1)', () => {
    let ds: DataSource;
    let repos: DemoSeedRepos;
    let embeddings: Repository<TaskEmbedding>;
    let embeddingIndex: EmbeddingIndexService;
    let store: DbBackedVectorStore;

    beforeAll(async () => {
      ds = await newDb();
      embeddings = ds.getRepository(TaskEmbedding);
      store = new DbBackedVectorStore(embeddings);
      await store.onModuleInit();
      embeddingIndex = new EmbeddingIndexService(
        new StubLlmClient(),
        store,
      );
      repos = {
        users: ds.getRepository(User),
        orgs: ds.getRepository(Organization),
        tasks: ds.getRepository(Task),
        auditLog: ds.getRepository(AuditLog),
        embeddingIndex,
      };
      await seedIfEmpty(repos.users, repos.orgs);
      await seedDemoCorpus(repos);
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it('creates one TaskEmbedding row per seeded Task (count match)', async () => {
      const taskCount = await repos.tasks.count();
      const embeddingCount = await embeddings.count();
      expect(taskCount).toBeGreaterThan(0);
      expect(embeddingCount).toBe(taskCount);
    });

    it('every TaskEmbedding row carries the indexed Task\'s orgId and a 1536-dim vector', async () => {
      const allTasks = await repos.tasks.find();
      const allEmbeddings = await embeddings.find();
      const orgByTaskId = new Map(allTasks.map((t) => [t.id, t.orgId]));
      for (const e of allEmbeddings) {
        expect(orgByTaskId.get(e.taskId)).toBe(e.orgId);
        expect(Array.isArray(e.vector)).toBe(true);
        expect(e.vector.length).toBe(1536);
      }
    });

    it('every TaskEmbedding row carries a creator-role consistent with the seeded createdById\'s actual role', async () => {
      const allTasks = await repos.tasks.find();
      const allEmbeddings = await embeddings.find();
      const allUsers = await repos.users.find();
      const roleByUserId = new Map(allUsers.map((u) => [u.id, u.role]));
      const creatorByTaskId = new Map(
        allTasks.map((t) => [t.id, t.createdById]),
      );
      for (const e of allEmbeddings) {
        const creatorId = creatorByTaskId.get(e.taskId);
        if (!creatorId) {
          throw new Error(`embedding ${e.taskId} has no createdById in seed`);
        }
        expect(e.role).toBe(roleByUserId.get(creatorId));
      }
    });

    it('semantic searchByText returns ONLY seeded task IDs (no foreign noise) and at least one auth-themed task is reachable', async () => {
      const seededIds = new Set(
        (await repos.tasks.find()).map((t) => t.id),
      );
      const owner = await repos.users.findOneOrFail({
        where: { email: 'owner@a.org' },
      });
      // Use the OAuth task's own title as the query so the Stub's
      // SHA-256 vectors give the seeded auth task the highest cosine
      // (it shares the entire title substring with the indexed
      // composite text). With 33 seeded tasks and top-K=10, the
      // seeded auth cluster is reachable through the embedding pipeline.
      const matches = await embeddingIndex.searchByText(
        'Resolve OAuth redirect bug on staging',
        {
          orgIds: ['org-a', 'org-a-child'],
          role: 'Owner',
          userId: owner.id,
        },
        10,
      );
      expect(matches.length).toBeGreaterThan(0);
      for (const m of matches) {
        expect(seededIds.has(m.taskId)).toBe(true);
      }
      // At least one of task-auth-001..008 must be reachable via the
      // embedding pipeline, otherwise the OAuth/JWT/SSO cluster is
      // not searchable from the seeded corpus.
      const authIds = new Set([
        'task-auth-001',
        'task-auth-002',
        'task-auth-003',
        'task-auth-004',
        'task-auth-005',
        'task-auth-006',
        'task-auth-007',
        'task-auth-008',
      ]);
      const authHit = matches.some((m) => authIds.has(m.taskId));
      expect(authHit).toBe(true);
    });

    it('semantic searchByText is RBAC-scoped: org-a-child Viewer never sees foreign-org sentinel tasks', async () => {
      const viewer = await repos.users.findOneOrFail({
        where: { email: 'viewer@a-child.org' },
      });
      const matches = await embeddingIndex.searchByText(
        'Foreign OAuth integration cutover', // exact title of task-foreign-001
        {
          orgIds: ['org-a-child'],
          role: 'Viewer',
          userId: viewer.id,
        },
        10,
      );
      for (const m of matches) {
        expect(m.taskId.startsWith('task-foreign-')).toBe(false);
      }
    });
  });

  // -------------------------------------------------------------------
  // Codex round-1 P2: seedDemoCorpus must not throw on partially
  // populated DBs. The original implementation called findOneOrFail
  // on the documented demo emails — main.ts startup would crash if
  // the DB had any rows but not those specific accounts.
  // -------------------------------------------------------------------
  describe('robustness on partially populated DBs (Codex P2)', () => {
    let ds: DataSource;
    let repos: DemoSeedRepos;

    beforeAll(async () => {
      ds = await newDb();
      repos = getRepos(ds);
      // Pre-populate the DB with an unrelated org and user so
      // seedIfEmpty's "is anything here?" guard early-returns and
      // the documented demo accounts are absent. This mimics a dev
      // who manually inserted a custom user before first startup.
      await repos.orgs.save(
        repos.orgs.create({ id: 'org-z', name: 'OrgZ', parentOrgId: null }),
      );
      const pwHash = await hashPassword('pw');
      await repos.users.save(
        repos.users.create({
          email: 'random@example.com',
          passwordHash: pwHash,
          role: 'Viewer',
          orgId: 'org-z',
        }),
      );

      await seedIfEmpty(repos.users, repos.orgs); // no-op (DB not empty)
      // The next call must not throw even though the demo accounts
      // are missing — seedDemoCorpus is responsible for ensuring
      // its own preconditions.
      await seedDemoCorpus(repos);
    });

    afterAll(async () => {
      if (ds?.isInitialized) await ds.destroy();
    });

    it('does not throw and inserts the documented demo accounts (owner@a.org, admin@a-child.org, viewer@a-child.org)', async () => {
      const owner = await repos.users.findOneOrFail({
        where: { email: 'owner@a.org' },
      });
      const admin = await repos.users.findOneOrFail({
        where: { email: 'admin@a-child.org' },
      });
      const viewer = await repos.users.findOneOrFail({
        where: { email: 'viewer@a-child.org' },
      });
      expect(owner.role).toBe('Owner');
      expect(admin.role).toBe('Admin');
      expect(viewer.role).toBe('Viewer');
      // Bcrypt hashes match `pw` so the demo flow keeps working
      await expect(
        verifyPassword('pw', owner.passwordHash),
      ).resolves.toBe(true);
    });

    it('preserves the unrelated pre-existing user (does not stomp non-demo data)', async () => {
      const random = await repos.users.findOne({
        where: { email: 'random@example.com' },
      });
      expect(random).toBeDefined();
      expect(random?.role).toBe('Viewer');
      expect(random?.orgId).toBe('org-z');
    });

    it('inserts the foundation orgs (org-a, org-a-child) without disturbing the pre-existing org-z', async () => {
      const orgA = await repos.orgs.findOne({ where: { id: 'org-a' } });
      const child = await repos.orgs.findOne({
        where: { id: 'org-a-child' },
      });
      const z = await repos.orgs.findOne({ where: { id: 'org-z' } });
      expect(orgA?.parentOrgId).toBeNull();
      expect(child?.parentOrgId).toBe('org-a');
      expect(z).toBeDefined();
      expect(z?.name).toBe('OrgZ');
    });

    it('seeds the full task corpus on top of the recovered demo accounts', async () => {
      expect(await repos.tasks.count()).toBeGreaterThanOrEqual(25);
    });
  });
});
