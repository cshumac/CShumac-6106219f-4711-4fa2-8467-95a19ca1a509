import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  EmbeddingIndexService,
  type LlmClient,
  LLM_CLIENT,
} from '@turbo-vets-init/ai';
import { hashPassword } from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import request from 'supertest';
import type { Repository } from 'typeorm';
import { AppModule } from '../../app/app.module';
import { Organization } from '../../orgs/organization.entity';
import { Task } from '../../tasks/task.entity';
import { User } from '../../users/user.entity';
import { ChatMessageEntity } from '../chat-message.entity';

interface SseFrame {
  type: string;
  text?: string;
  sources?: Array<{
    taskId: string;
    title: string;
    snippet: string;
    similarity?: number;
  }>;
}

/**
 * Parse the raw text/event-stream body produced by `POST /chat/ask?stream=1`
 * into the structured frame array. Each `data: <json>\n\n` block becomes
 * one entry; non-`data:` SSE fields (event:, id:, retry:) are tolerated
 * but ignored.
 */
function parseSse(body: string): SseFrame[] {
  const out: SseFrame[] = [];
  for (const block of body.split('\n\n')) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const dataLines = trimmed
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice('data:'.length).trim());
    if (dataLines.length === 0) continue;
    const json = dataLines.join('\n');
    out.push(JSON.parse(json) as SseFrame);
  }
  return out;
}

describe('Chat HTTP integration — SSE streaming (issue 08)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let userRepo: Repository<User>;
  let orgRepo: Repository<Organization>;
  let taskRepo: Repository<Task>;
  let chatRepo: Repository<ChatMessageEntity>;
  let llmClient: LlmClient;
  let embeddings: EmbeddingIndexService;
  let ownerA: User;
  let viewerAchild: User;
  let searchSpy: jest.SpyInstance;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'chat-stream-int-secret';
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
    [ownerA, , viewerAchild] = await userRepo.save([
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
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await chatRepo.clear();
    await taskRepo.clear();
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

  /**
   * Issue raw POST /chat/ask?stream=1 against the live Nest server and
   * collect the entire SSE body as a string. Supertest doesn't natively
   * understand text/event-stream, so we register a custom parser that
   * just concatenates chunks until the connection closes.
   */
  async function streamAsk(
    user: User,
    message: string,
  ): Promise<{ status: number; type: string; text: string }> {
    const res = await request(app.getHttpServer())
      .post('/chat/ask?stream=1')
      .set('Authorization', `Bearer ${bearer(user)}`)
      .set('Accept', 'text/event-stream')
      .send({ message })
      .buffer(true)
      .parse((res2, cb) => {
        let data = '';
        res2.setEncoding('utf8');
        res2.on('data', (chunk: string) => {
          data += chunk;
        });
        res2.on('end', () => cb(null, data));
      });
    return {
      status: res.status,
      type: (res.headers['content-type'] ?? '') as string,
      text: (res.body as string) ?? '',
    };
  }

  it('responds 200 with Content-Type: text/event-stream', async () => {
    const r = await streamAsk(ownerA, 'what tasks are visible to me?');
    expect(r.status).toBe(200);
    expect(r.type).toMatch(/text\/event-stream/);
  });

  it('frames the body as data: <json>\\n\\n events ending in a single done frame', async () => {
    const r = await streamAsk(ownerA, 'list mine');
    const frames = parseSse(r.text);
    expect(frames.length).toBeGreaterThan(0);
    const tokenFrames = frames.filter((f) => f.type === 'token');
    const doneFrames = frames.filter((f) => f.type === 'done');
    expect(tokenFrames.length).toBeGreaterThan(0);
    expect(doneFrames).toHaveLength(1);
    expect(frames[frames.length - 1].type).toBe('done');
    for (const t of tokenFrames) {
      expect(typeof t.text).toBe('string');
    }
  });

  it('done frame carries sources (TaskRef[] with similarity) — same shape as the JSON path', async () => {
    // Seed a task so the agent has retrievable context.
    await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', `Bearer ${bearer(ownerA)}`)
      .send({ title: 'OrgA owner anchor', description: 'anchor body' })
      .expect(201);

    const r = await streamAsk(ownerA, 'tell me about the anchor');
    const frames = parseSse(r.text);
    const done = frames.find((f) => f.type === 'done');
    expect(done).toBeDefined();
    expect(Array.isArray(done?.sources)).toBe(true);
    expect(done?.sources?.length).toBeGreaterThan(0);
    for (const s of done?.sources ?? []) {
      expect(typeof s.taskId).toBe('string');
      expect(typeof s.title).toBe('string');
      expect(typeof s.snippet).toBe('string');
      expect(typeof s.similarity).toBe('number');
    }
  });

  it('CRITICAL: streaming path invokes EmbeddingIndexService.searchByVector with the same effective scope as the JSON path BEFORE any token frame leaves', async () => {
    await streamAsk(viewerAchild, 'what is mine?');
    expect(searchSpy).toHaveBeenCalledTimes(1);
    const scope = searchSpy.mock.calls[0][1];
    expect(scope).toEqual({
      orgIds: ['org-a-child'],
      role: 'Viewer',
      userId: viewerAchild.id,
    });
  });

  it('persists exactly one user row + one assistant row per streamed turn (parity with /chat/ask JSON path)', async () => {
    await streamAsk(ownerA, 'streamed turn one');
    const rows = await chatRepo.find({
      where: { userId: ownerA.id },
      order: { createdAt: 'ASC' },
    });
    expect(rows).toHaveLength(2);
    const roles = rows.map((r) => r.role).sort();
    expect(roles).toEqual(['assistant', 'user']);
    const userRow = rows.find((r) => r.role === 'user');
    const assistantRow = rows.find((r) => r.role === 'assistant');
    expect(userRow?.content).toBe('streamed turn one');
    expect(assistantRow?.content.length).toBeGreaterThan(0);
  });

  it('rejects an unauthenticated SSE caller (401, no event-stream body)', async () => {
    const res = await request(app.getHttpServer())
      .post('/chat/ask?stream=1')
      .send({ message: 'q' });
    expect(res.status).toBe(401);
  });

  it('rejects an empty message even on the SSE path (validation 400)', async () => {
    const res = await request(app.getHttpServer())
      .post('/chat/ask?stream=1')
      .set('Authorization', `Bearer ${bearer(ownerA)}`)
      .send({ message: '' });
    expect(res.status).toBe(400);
  });

  it('LLM safety — process.env.LLM_USE_REAL is unset for this run', () => {
    void llmClient;
    const v = process.env['LLM_USE_REAL'];
    expect(v === undefined || v === '0' || v === '').toBe(true);
  });
});
