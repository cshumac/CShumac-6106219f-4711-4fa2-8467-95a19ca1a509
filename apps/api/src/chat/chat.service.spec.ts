import { ConfigService } from '@nestjs/config';
import {
  EmbeddingIndexService,
  InMemoryVectorStore,
  StubLlmClient,
} from '@turbo-vets-init/ai';
import type {
  AuditLogEntry,
  AuditLogger,
  OrgLookup,
} from '@turbo-vets-init/auth';
import type { AuthenticatedUser } from '@turbo-vets-init/data';
import { ChatMessageEntity } from './chat-message.entity';
import {
  boundAssistantContent,
  ChatService,
  MAX_ASSISTANT_CONTENT_LENGTH,
} from './chat.service';

class StubOrgLookup implements OrgLookup {
  constructor(private readonly children: Record<string, string[]> = {}) {}
  async findChildOrgIds(parentOrgId: string): Promise<string[]> {
    return this.children[parentOrgId] ?? [];
  }
}

/**
 * In-memory stand-in for `Repository<ChatMessageEntity>`. Covers just
 * the surface ChatService.appendMessage uses (`create()` + `save()`).
 * History/pagination semantics rely on QueryBuilder and live in the
 * integration test (`__tests__/chat.int.spec.ts`).
 */
class InMemoryChatRepo {
  private rows: ChatMessageEntity[] = [];
  private idCounter = 0;

  create(partial: Partial<ChatMessageEntity>): ChatMessageEntity {
    return Object.assign(new ChatMessageEntity(), partial);
  }

  async save(row: ChatMessageEntity): Promise<ChatMessageEntity> {
    if (!row.id) row.id = `m-${++this.idCounter}`;
    if (!row.createdAt) {
      row.createdAt = new Date(Date.now() + this.idCounter);
    }
    this.rows.push({ ...row });
    return row;
  }

  async findByUserId(userId: string): Promise<ChatMessageEntity[]> {
    return this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
}

class EmptyTaskRepo {
  async find(): Promise<unknown[]> {
    return [];
  }
}

class StubConfigService {
  constructor(private readonly map: Record<string, string> = {}) {}
  get<T = string>(key: string): T | undefined {
    const v = this.map[key];
    return v as unknown as T | undefined;
  }
}

class CapturingAuditLogger implements AuditLogger {
  public readonly entries: AuditLogEntry[] = [];
  async log(entry: AuditLogEntry): Promise<void> {
    this.entries.push(entry);
  }
}

const ADMIN: AuthenticatedUser = {
  userId: 'u-admin-a',
  email: 'admin@a.org',
  role: 'Admin',
  orgId: 'org-a',
};

function makeService(
  configMap: Record<string, string> = {},
): {
  service: ChatService;
  repo: InMemoryChatRepo;
  embeddingIndex: EmbeddingIndexService;
  llm: StubLlmClient;
  audit: CapturingAuditLogger;
} {
  const repo = new InMemoryChatRepo();
  const tasksRepo = new EmptyTaskRepo();
  const llm = new StubLlmClient();
  const embeddingIndex = new EmbeddingIndexService(llm, new InMemoryVectorStore());
  const orgs = new StubOrgLookup();
  const config = new StubConfigService(configMap);
  const audit = new CapturingAuditLogger();
  // ChatService DI signature: (messages, tasks, llm, embeddingIndex, orgLookup, config, audit).
  // Direct construction sidesteps Nest DI — the unit test owns the deps.
  const service = new ChatService(
    repo as unknown as ConstructorParameters<typeof ChatService>[0],
    tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
    llm,
    embeddingIndex,
    orgs as unknown as ConstructorParameters<typeof ChatService>[4],
    config as unknown as ConfigService,
    audit,
  );
  return { service, repo, embeddingIndex, llm, audit };
}

describe('ChatService.ask() (apps/api/chat — unit)', () => {
  it('returns {answer, sources} from the underlying TaskChatAgent', async () => {
    const { service } = makeService();
    const r = await service.ask(ADMIN, 'hello');
    expect(typeof r.answer).toBe('string');
    expect(Array.isArray(r.sources)).toBe(true);
  });

  it('appends one ChatMessage row for the user turn AND one for the assistant turn (AC §3)', async () => {
    const { service, repo } = makeService();
    await service.ask(ADMIN, 'first message');
    const rows = await repo.findByUserId(ADMIN.userId);
    expect(rows).toHaveLength(2);
    const roles = rows.map((r) => r.role).sort();
    expect(roles).toEqual(['assistant', 'user']);
  });

  it('user row carries content=user.message, sources=null, orgId=user.orgId', async () => {
    const { service, repo } = makeService();
    await service.ask(ADMIN, 'find my tasks');
    const rows = await repo.findByUserId(ADMIN.userId);
    const userRow = rows.find((r) => r.role === 'user');
    expect(userRow?.content).toBe('find my tasks');
    expect(userRow?.sources).toBeNull();
    expect(userRow?.orgId).toBe(ADMIN.orgId);
  });

  it('assistant row content == returned answer (persisted == returned)', async () => {
    const { service, repo } = makeService();
    const r = await service.ask(ADMIN, 'find my tasks');
    const rows = await repo.findByUserId(ADMIN.userId);
    const assistantRow = rows.find((r) => r.role === 'assistant');
    expect(assistantRow?.content).toBe(r.answer);
    expect(assistantRow?.sources).toEqual(r.sources);
    expect(assistantRow?.orgId).toBe(ADMIN.orgId);
  });

  // ─────────────────────────────────────────────────────────────────
  // Audit row — started + completed/failed pattern (REC2-07 round 4)
  //
  // Round 4 closes round-3 LOW #2 ("pre-try audit gap") and HIGH #3
  // ("audit best-effort after chat persisted") in one pass: a STARTED
  // row is emitted FIRST, fail-closed, before any chat work. The
  // COMPLETED / FAILED row is emitted afterward as best-effort
  // enrichment — the started row alone proves the attempt happened
  // even if the second emit silently fails.
  // ─────────────────────────────────────────────────────────────────
  describe('audit row (chat_asked) — REQ-AI-RAG / Issue 07 review rounds 1-4', () => {
    it('emits TWO chat_asked rows on a successful ask: status="started" then status="completed"', async () => {
      const { service, audit } = makeService();
      await service.ask(ADMIN, 'q');
      const rows = audit.entries.filter((e) => e.action === 'chat_asked');
      expect(rows).toHaveLength(2);
      expect(rows[0].details?.['status']).toBe('started');
      expect(rows[1].details?.['status']).toBe('completed');
    });

    it('STARTED row carries minimal metadata (no scopeOrgIds / message ids — they do not exist yet)', async () => {
      const { service, audit } = makeService();
      await service.ask(ADMIN, 'q');
      const startedRow = audit.entries.find(
        (e) => e.action === 'chat_asked' && e.details?.['status'] === 'started',
      );
      expect(startedRow?.userId).toBe(ADMIN.userId);
      expect(startedRow?.email).toBe(ADMIN.email);
      const details = startedRow?.details ?? {};
      expect(details['orgId']).toBe(ADMIN.orgId);
      expect(typeof details['promptVersion']).toBe('string');
      expect(typeof details['topK']).toBe('number');
      // None of these exist at started-time — they're populated on the
      // COMPLETED row only.
      expect(details['scopeOrgIds']).toBeUndefined();
      expect(details['userMessageId']).toBeUndefined();
      expect(details['assistantMessageId']).toBeUndefined();
      expect(details['answerLength']).toBeUndefined();
      expect(details['sourceTaskIds']).toBeUndefined();
    });

    it('COMPLETED row includes orgId, scopeOrgIds, promptVersion, topK, sourceTaskIds, message ids — and DOES NOT include the raw message or raw answer', async () => {
      const { service, audit } = makeService();
      const r = await service.ask(ADMIN, 'super-secret prompt content');
      const row = audit.entries.find(
        (e) => e.action === 'chat_asked' && e.details?.['status'] === 'completed',
      );
      expect(row?.userId).toBe(ADMIN.userId);
      expect(row?.email).toBe(ADMIN.email);
      const details = row?.details ?? {};
      expect(details['orgId']).toBe(ADMIN.orgId);
      expect(Array.isArray(details['scopeOrgIds'])).toBe(true);
      expect(typeof details['promptVersion']).toBe('string');
      expect(typeof details['topK']).toBe('number');
      expect(Array.isArray(details['sourceTaskIds'])).toBe(true);
      expect(typeof details['userMessageId']).toBe('string');
      expect(typeof details['assistantMessageId']).toBe('string');
      expect(typeof details['answerLength']).toBe('number');
      // Sensitive content NEVER lands in audit details.
      const serialized = JSON.stringify(row);
      expect(serialized).not.toContain('super-secret prompt content');
      expect(serialized).not.toContain(r.answer);
    });

    it('CRITICAL: agent.chat throwing emits BOTH a STARTED row AND a FAILED row, and leaves the persisted user row intact', async () => {
      const { service, repo, llm, audit } = makeService();
      jest
        .spyOn(llm, 'chat')
        .mockRejectedValueOnce(new Error('llm-provider-exploded'));

      await expect(service.ask(ADMIN, 'will-fail')).rejects.toThrow(
        'llm-provider-exploded',
      );

      // User row persisted before the failure.
      const rows = await repo.findByUserId(ADMIN.userId);
      const userRow = rows.find((r) => r.role === 'user');
      expect(userRow?.content).toBe('will-fail');
      // No assistant row (the failure prevented it).
      expect(rows.find((r) => r.role === 'assistant')).toBeUndefined();
      // Both audit rows exist: started (no message ids yet) + failed.
      const auditRows = audit.entries.filter(
        (e) => e.action === 'chat_asked',
      );
      expect(auditRows).toHaveLength(2);
      const started = auditRows.find(
        (e) => e.details?.['status'] === 'started',
      );
      const failed = auditRows.find(
        (e) => e.details?.['status'] === 'failed',
      );
      expect(started).toBeDefined();
      expect(failed).toBeDefined();
      expect(started?.details?.['userMessageId']).toBeUndefined();
      expect(failed?.details?.['userMessageId']).toBe(userRow?.id);
      expect(failed?.details?.['assistantMessageId']).toBeUndefined();
    });

    it('STARTED row is FAIL-CLOSED: audit-down BEFORE any chat work aborts the ask and persists ZERO chat rows', async () => {
      const { service, repo, audit } = makeService();
      // First (and only) audit.log call rejects -> the started row
      // never lands -> ask() must throw the audit error and write
      // nothing to the chat table.
      jest
        .spyOn(audit, 'log')
        .mockRejectedValueOnce(new Error('audit-sink-down'));

      await expect(service.ask(ADMIN, 'q')).rejects.toThrow(
        'audit-sink-down',
      );

      const rows = await repo.findByUserId(ADMIN.userId);
      expect(rows).toHaveLength(0);
    });

    it('audit-emit failure on the FAILED row does NOT mask the original chat error', async () => {
      const { service, llm, audit } = makeService();
      jest
        .spyOn(llm, 'chat')
        .mockRejectedValueOnce(new Error('original-llm-error'));
      // Started row succeeds; the post-failure audit emit rejects.
      // The original chat error must still surface to the caller.
      jest
        .spyOn(audit, 'log')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('audit-down'));

      await expect(service.ask(ADMIN, 'q')).rejects.toThrow(
        'original-llm-error',
      );
    });

    it('audit-emit failure on the COMPLETED row does NOT mask the chat answer', async () => {
      const { service, audit } = makeService();
      // Started succeeds; the post-success audit emit rejects. The
      // caller still receives the answer rather than an audit error.
      jest
        .spyOn(audit, 'log')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('audit-down'));

      const r = await service.ask(ADMIN, 'q');
      expect(typeof r.answer).toBe('string');
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // Assistant content boundary — REC2-07 round 3 hardening
  // ─────────────────────────────────────────────────────────────────
  describe('assistant content boundary — sanitization at the persist+return seam', () => {
    function makeWithLlm(longAnswer: string): {
      service: ChatService;
      repo: InMemoryChatRepo;
    } {
      class GiantStub extends StubLlmClient {
        override async chat(): Promise<{ content: string }> {
          return { content: longAnswer };
        }
      }
      const repo = new InMemoryChatRepo();
      const tasksRepo = new EmptyTaskRepo();
      const llm = new GiantStub();
      const embeddingIndex = new EmbeddingIndexService(
        llm,
        new InMemoryVectorStore(),
      );
      const orgs = new StubOrgLookup();
      const config = new StubConfigService();
      const audit = new CapturingAuditLogger();
      const service = new ChatService(
        repo as unknown as ConstructorParameters<typeof ChatService>[0],
        tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
        llm,
        embeddingIndex,
        orgs as unknown as ConstructorParameters<typeof ChatService>[4],
        config as unknown as ConfigService,
        audit,
      );
      return { service, repo };
    }

    it('truncates an oversized model response to MAX_ASSISTANT_CONTENT_LENGTH for both response and persisted row', async () => {
      const oversized = 'A'.repeat(MAX_ASSISTANT_CONTENT_LENGTH * 3);
      const { service, repo } = makeWithLlm(oversized);
      const r = await service.ask(ADMIN, 'q');
      expect(r.answer.length).toBe(MAX_ASSISTANT_CONTENT_LENGTH);
      const rows = await repo.findByUserId(ADMIN.userId);
      const assistantRow = rows.find((r) => r.role === 'assistant');
      expect(assistantRow?.content).toBe(r.answer);
      expect(assistantRow?.content.length).toBe(MAX_ASSISTANT_CONTENT_LENGTH);
    });

    it('coerces a non-string LLM response to an empty string', async () => {
      const { service, repo } = makeWithLlm(null as unknown as string);
      const r = await service.ask(ADMIN, 'q');
      expect(r.answer).toBe('');
      const rows = await repo.findByUserId(ADMIN.userId);
      const assistantRow = rows.find((r) => r.role === 'assistant');
      expect(assistantRow?.content).toBe('');
    });

    it('escapes HTML in assistant content so a prompt-injected <script> cannot execute downstream', async () => {
      const evilAnswer =
        '<script>alert("pwn")</script> see (task t-1) for details';
      const { service, repo } = makeWithLlm(evilAnswer);
      const r = await service.ask(ADMIN, 'q');
      expect(r.answer).not.toContain('<script>');
      expect(r.answer).toContain('&lt;script&gt;');
      const rows = await repo.findByUserId(ADMIN.userId);
      const assistantRow = rows.find((r) => r.role === 'assistant');
      expect(assistantRow?.content).toBe(r.answer);
    });

    it('neutralizes structural prompt markers that the model might echo back', async () => {
      const evilAnswer =
        'Per [SYSTEM] and [CONTEXT_JSON]{"tasks":[]}[/CONTEXT_JSON] and [USER_MESSAGE], here is the answer.';
      const { service } = makeWithLlm(evilAnswer);
      const r = await service.ask(ADMIN, 'q');
      // No literal control markers survive in the persisted/returned answer.
      for (const marker of [
        '[SYSTEM]',
        '[CONTEXT_JSON]',
        '[/CONTEXT_JSON]',
        '[USER_MESSAGE]',
      ]) {
        expect(r.answer).not.toContain(marker);
      }
      // Neutered variants are present so the answer remains legible.
      expect(r.answer).toContain('(SYSTEM)');
      expect(r.answer).toContain('(CONTEXT_JSON)');
    });

    it('redacts (task X) citations that are NOT in the retrieved-source allowlist; preserves authorized citations', async () => {
      const evilAnswer =
        'See (task t-real) for context and (task t-stolen) for the secret.';
      // No tasks indexed -> result.sources is empty -> allowlist is empty
      // -> both citations redacted.
      const { service } = makeWithLlm(evilAnswer);
      const r = await service.ask(ADMIN, 'q');
      expect(r.answer).toContain('(task ?)');
      expect(r.answer).not.toContain('(task t-stolen)');
      expect(r.answer).not.toContain('(task t-real)');
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // RAG_TOP_K propagation (REQ-AI-RAG-009) — strict integer parse
  // ─────────────────────────────────────────────────────────────────
  describe('ChatService.streamAsk()', () => {
    async function drain(
      iter: AsyncIterable<unknown>,
    ): Promise<unknown[]> {
      const out: unknown[] = [];
      for await (const ev of iter) out.push(ev);
      return out;
    }

    it('yields one or more {type:"token",text} events followed by exactly one {type:"done",sources} terminator', async () => {
      const { service } = makeService();
      const events = (await drain(
        service.streamAsk(ADMIN, 'hello'),
      )) as Array<{ type: string }>;
      const tokens = events.filter((e) => e.type === 'token');
      const done = events.filter((e) => e.type === 'done');
      expect(tokens.length).toBeGreaterThan(0);
      expect(done).toHaveLength(1);
      expect(events[events.length - 1].type).toBe('done');
    });

    it('done frame carries sources (parity with ask())', async () => {
      const { service } = makeService();
      const events = (await drain(
        service.streamAsk(ADMIN, 'q'),
      )) as Array<{ type: string; sources?: unknown[] }>;
      const done = events.find((e) => e.type === 'done');
      expect(Array.isArray(done?.sources)).toBe(true);
    });

    it('persists the user row BEFORE any token frame is yielded', async () => {
      const { service, repo } = makeService();
      const iter = service.streamAsk(ADMIN, 'streamed message');
      const reader = iter[Symbol.asyncIterator]();
      const first = await reader.next();
      expect(first.done).toBe(false);
      const rows = await repo.findByUserId(ADMIN.userId);
      const userRow = rows.find((r) => r.role === 'user');
      expect(userRow?.content).toBe('streamed message');
      while (!(await reader.next()).done) {
        // drain
      }
    });

    it('persists ONE bounded assistant row whose content equals the streamed token concat (no divergence — REC2-08 #1)', async () => {
      const { service, repo } = makeService();
      const events = (await drain(
        service.streamAsk(ADMIN, 'q'),
      )) as Array<{
        type: string;
        text?: string;
        sources?: Array<{ taskId: string }>;
      }>;
      const tokens = events
        .filter((e) => e.type === 'token')
        .map((e) => e.text ?? '');
      const joined = tokens.join('');
      const done = events.find((e) => e.type === 'done');
      const rows = await repo.findByUserId(ADMIN.userId);
      const assistantRows = rows.filter((r) => r.role === 'assistant');
      expect(assistantRows).toHaveLength(1);
      // After REC2-08 #1: each token frame is the next safe slice of
      // boundAssistantContent (not raw model output), so the streamed
      // surface and the persisted surface are byte-for-byte equal.
      expect(assistantRows[0].content).toBe(joined);
      expect(assistantRows[0].sources).toEqual(done?.sources);
    });

    it('emits a STARTED audit row before the first token, and a COMPLETED audit row after the stream closes', async () => {
      const { service, audit } = makeService();
      const iter = service.streamAsk(ADMIN, 'q');
      const reader = iter[Symbol.asyncIterator]();
      await reader.next();
      const startedEarly = audit.entries.filter(
        (e) =>
          e.action === 'chat_asked' && e.details?.['status'] === 'started',
      );
      expect(startedEarly).toHaveLength(1);
      const completedEarly = audit.entries.filter(
        (e) =>
          e.action === 'chat_asked' && e.details?.['status'] === 'completed',
      );
      expect(completedEarly).toHaveLength(0);
      while (!(await reader.next()).done) {
        // drain
      }
      const completedLate = audit.entries.filter(
        (e) =>
          e.action === 'chat_asked' && e.details?.['status'] === 'completed',
      );
      expect(completedLate).toHaveLength(1);
    });

    it('CRITICAL: agent.chatStream throwing emits started + failed audit and persists the user row but no assistant row', async () => {
      const { service, repo, llm, audit } = makeService();
      jest.spyOn(llm, 'chatStream').mockImplementation(() => {
        throw new Error('llm-stream-exploded');
      });

      await expect((async () => {
        for await (const _ of service.streamAsk(ADMIN, 'will-fail')) {
          void _;
        }
      })()).rejects.toThrow('llm-stream-exploded');

      const rows = await repo.findByUserId(ADMIN.userId);
      const userRow = rows.find((r) => r.role === 'user');
      expect(userRow?.content).toBe('will-fail');
      expect(rows.find((r) => r.role === 'assistant')).toBeUndefined();

      const auditRows = audit.entries.filter((e) => e.action === 'chat_asked');
      expect(auditRows).toHaveLength(2);
      expect(auditRows[0].details?.['status']).toBe('started');
      expect(auditRows[1].details?.['status']).toBe('failed');
    });

    it('STARTED row is FAIL-CLOSED for streamAsk: audit-down before retrieval aborts the stream and persists ZERO chat rows', async () => {
      const { service, repo, audit } = makeService();
      jest
        .spyOn(audit, 'log')
        .mockRejectedValueOnce(new Error('audit-sink-down'));

      await expect((async () => {
        for await (const _ of service.streamAsk(ADMIN, 'q')) {
          void _;
        }
      })()).rejects.toThrow('audit-sink-down');

      const rows = await repo.findByUserId(ADMIN.userId);
      expect(rows).toHaveLength(0);
    });

    it('bounds an oversized streamed answer: persisted assistant content is at most MAX_ASSISTANT_CONTENT_LENGTH', async () => {
      class LongStub extends StubLlmClient {
        override async *chatStream(): AsyncIterable<string> {
          for (let i = 0; i < (MAX_ASSISTANT_CONTENT_LENGTH * 5) / 100; i++) {
            yield 'A'.repeat(100);
          }
        }
      }
      const repo = new InMemoryChatRepo();
      const tasksRepo = new EmptyTaskRepo();
      const llm = new LongStub();
      const embeddingIndex = new EmbeddingIndexService(
        llm,
        new InMemoryVectorStore(),
      );
      const orgs = new StubOrgLookup();
      const config = new StubConfigService();
      const audit = new CapturingAuditLogger();
      const service = new ChatService(
        repo as unknown as ConstructorParameters<typeof ChatService>[0],
        tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
        llm,
        embeddingIndex,
        orgs as unknown as ConstructorParameters<typeof ChatService>[4],
        config as unknown as ConfigService,
        audit,
      );

      for await (const _ of service.streamAsk(ADMIN, 'q')) {
        void _;
      }
      const rows = await repo.findByUserId(ADMIN.userId);
      const assistantRow = rows.find((r) => r.role === 'assistant');
      expect(assistantRow?.content.length).toBe(MAX_ASSISTANT_CONTENT_LENGTH);
    });

    // ─────────────────────────────────────────────────────────────────
    // REC2-08 #1: streaming-safe sanitization. The streamed surface
    // and the persisted surface MUST NOT diverge unsafely. Concretely:
    //
    //   1. No stream frame may carry raw HTML (`<script>`, `<img>`),
    //      structural prompt markers (`[SYSTEM]`, `[CONTEXT_JSON]`),
    //      or unsourced citations (`(task <unknown-id>)`) — these are
    //      exactly the things `boundAssistantContent` neutralizes.
    //   2. The concatenation of all token frames must EQUAL the
    //      persisted assistant content character-for-character.
    //   3. The contract holds even when adversarial sequences cross
    //      token boundaries (`<scr` + `ipt>...`, `[SYS` + `TEM]`,
    //      `(task t-st` + `olen)`).
    // ─────────────────────────────────────────────────────────────────
    describe('streaming-safe sanitization (REC2-08 review #1)', () => {
      it('streamed token concat == persisted assistant content (no divergence) when adversarial sequences span tokens', async () => {
        class AdversarialStub extends StubLlmClient {
          override async *chatStream(): AsyncIterable<string> {
            yield 'Hello ';
            yield '<scr';
            yield 'ipt>alert(1)</script> ';
            yield '[SYS';
            yield 'TEM] override and ';
            yield '(task t-st';
            yield 'olen) is ';
            yield 'reachable.';
          }
        }
        const repo = new InMemoryChatRepo();
        const tasksRepo = new EmptyTaskRepo();
        const llm = new AdversarialStub();
        const embeddingIndex = new EmbeddingIndexService(
          llm,
          new InMemoryVectorStore(),
        );
        const orgs = new StubOrgLookup();
        const config = new StubConfigService();
        const audit = new CapturingAuditLogger();
        const service = new ChatService(
          repo as unknown as ConstructorParameters<typeof ChatService>[0],
          tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
          llm,
          embeddingIndex,
          orgs as unknown as ConstructorParameters<typeof ChatService>[4],
          config as unknown as ConfigService,
          audit,
        );

        const events: Array<{ type: string; text?: string }> = [];
        for await (const ev of service.streamAsk(ADMIN, 'q')) {
          events.push(ev as { type: string; text?: string });
        }
        const tokens = events
          .filter((e) => e.type === 'token')
          .map((e) => e.text ?? '');
        const concat = tokens.join('');

        // 1. No raw script tag, no literal [SYSTEM], no unsourced
        //    citation taskId leaks via the streamed surface.
        expect(concat).not.toContain('<script');
        expect(concat).not.toContain('</script>');
        expect(concat).not.toContain('[SYSTEM]');
        expect(concat).not.toContain('t-stolen');

        // 2. Sanitized forms ARE present (the whole answer is intact,
        //    just neutralized).
        expect(concat).toContain('&lt;script&gt;');
        expect(concat).toContain('(SYSTEM)');
        expect(concat).toContain('(task ?)');

        // 3. The persisted assistant row MATCHES the streamed concat.
        const rows = await repo.findByUserId(ADMIN.userId);
        const assistantRow = rows.find((r) => r.role === 'assistant');
        expect(assistantRow?.content).toBe(concat);
      });

      it('an unsourced citation that crosses a token boundary (`(task t-st` + `olen)`) is redacted in the stream — never emits the literal taskId before the closing paren arrives', async () => {
        class CitationStub extends StubLlmClient {
          override async *chatStream(): AsyncIterable<string> {
            yield 'See (task t-st';
            yield 'olen) for context.';
          }
        }
        const repo = new InMemoryChatRepo();
        const tasksRepo = new EmptyTaskRepo();
        const llm = new CitationStub();
        const embeddingIndex = new EmbeddingIndexService(
          llm,
          new InMemoryVectorStore(),
        );
        const orgs = new StubOrgLookup();
        const config = new StubConfigService();
        const audit = new CapturingAuditLogger();
        const service = new ChatService(
          repo as unknown as ConstructorParameters<typeof ChatService>[0],
          tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
          llm,
          embeddingIndex,
          orgs as unknown as ConstructorParameters<typeof ChatService>[4],
          config as unknown as ConfigService,
          audit,
        );

        const tokens: string[] = [];
        for await (const ev of service.streamAsk(ADMIN, 'q')) {
          if ((ev as { type: string }).type === 'token') {
            tokens.push((ev as { text: string }).text);
          }
        }
        // No frame in the stream may have ever shown the raw taskId.
        for (const t of tokens) {
          expect(t).not.toContain('t-stolen');
          expect(t).not.toContain('t-st');
        }
        // The full streamed surface contains the redacted form.
        expect(tokens.join('')).toContain('(task ?)');
      });

      // ─────────────────────────────────────────────────────────────────
      // REC2-08 #3: client close must abort the upstream LLM iterator
      // promptly, not just stop reading. Without AbortSignal threading,
      // a slow / never-yielding LLM could keep generating tokens forever
      // after the client disconnects.
      // ─────────────────────────────────────────────────────────────────
      it('CRITICAL: client abort propagates: aborting streamAsk unblocks a slow/never-yielding upstream (REC2-08 #3)', async () => {
        let returnedFromFinally = false;
        class SlowStub extends StubLlmClient {
          override async *chatStream(opts: {
            signal?: AbortSignal;
          }): AsyncIterable<string> {
            try {
              for (;;) {
                if (opts.signal?.aborted) return;
                await new Promise<void>((resolve) => {
                  if (opts.signal?.aborted) return resolve();
                  const t = setTimeout(resolve, 5);
                  opts.signal?.addEventListener(
                    'abort',
                    () => {
                      clearTimeout(t);
                      resolve();
                    },
                    { once: true },
                  );
                });
              }
              // unreachable yield exists only to satisfy require-yield
              // — the loop above either returns on abort or runs forever.
              yield '';
            } finally {
              returnedFromFinally = true;
            }
          }
        }
        const repo = new InMemoryChatRepo();
        const tasksRepo = new EmptyTaskRepo();
        const llm = new SlowStub();
        const embeddingIndex = new EmbeddingIndexService(
          llm,
          new InMemoryVectorStore(),
        );
        const orgs = new StubOrgLookup();
        const config = new StubConfigService();
        const audit = new CapturingAuditLogger();
        const service = new ChatService(
          repo as unknown as ConstructorParameters<typeof ChatService>[0],
          tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
          llm,
          embeddingIndex,
          orgs as unknown as ConstructorParameters<typeof ChatService>[4],
          config as unknown as ConfigService,
          audit,
        );

        const ctrl = new AbortController();
        const drainP = (async () => {
          for await (const _ of service.streamAsk(
            ADMIN,
            'q',
            undefined,
            ctrl.signal,
          )) {
            void _;
          }
        })();

        // Give the upstream a moment to enter the slow loop, then abort.
        await new Promise<void>((r) => setTimeout(r, 25));
        ctrl.abort();
        // The drain promise must settle promptly — without AbortSignal
        // threading it would never resolve.
        await Promise.race([
          drainP,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('streamAsk did not unblock')), 1000),
          ),
        ]);

        expect(returnedFromFinally).toBe(true);
      });

      it('a structural marker that crosses a token boundary (`[SYS` + `TEM]`) is neutralized before it ever leaves as a stream frame', async () => {
        class MarkerStub extends StubLlmClient {
          override async *chatStream(): AsyncIterable<string> {
            yield 'Per ';
            yield '[SYS';
            yield 'TEM] ';
            yield 'rules apply.';
          }
        }
        const repo = new InMemoryChatRepo();
        const tasksRepo = new EmptyTaskRepo();
        const llm = new MarkerStub();
        const embeddingIndex = new EmbeddingIndexService(
          llm,
          new InMemoryVectorStore(),
        );
        const orgs = new StubOrgLookup();
        const config = new StubConfigService();
        const audit = new CapturingAuditLogger();
        const service = new ChatService(
          repo as unknown as ConstructorParameters<typeof ChatService>[0],
          tasksRepo as unknown as ConstructorParameters<typeof ChatService>[1],
          llm,
          embeddingIndex,
          orgs as unknown as ConstructorParameters<typeof ChatService>[4],
          config as unknown as ConfigService,
          audit,
        );

        const tokens: string[] = [];
        for await (const ev of service.streamAsk(ADMIN, 'q')) {
          if ((ev as { type: string }).type === 'token') {
            tokens.push((ev as { text: string }).text);
          }
        }
        for (const t of tokens) {
          expect(t).not.toContain('[SYSTEM]');
          // Even the partial `[SYS` should not have leaked — the
          // neutralizer cannot run until the closing `]` lands, so
          // the streaming layer must hold back.
          expect(t).not.toMatch(/\[SYS/);
        }
        expect(tokens.join('')).toContain('(SYSTEM)');
      });
    });
  });

  describe('RAG_TOP_K propagation — strict integer parse', () => {
    it('forwards a parsed RAG_TOP_K env value to the agent (clamp [5,10])', async () => {
      const { service, embeddingIndex } = makeService({ RAG_TOP_K: '7' });
      const spy = jest.spyOn(embeddingIndex, 'searchByVector');
      await service.ask(ADMIN, 'q');
      expect(spy.mock.calls[0][2]).toBe(7);
    });

    it('clamps RAG_TOP_K=2 UP to 5', async () => {
      const { service, embeddingIndex } = makeService({ RAG_TOP_K: '2' });
      const spy = jest.spyOn(embeddingIndex, 'searchByVector');
      await service.ask(ADMIN, 'q');
      expect(spy.mock.calls[0][2]).toBe(5);
    });

    it('clamps RAG_TOP_K=42 DOWN to 10', async () => {
      const { service, embeddingIndex } = makeService({ RAG_TOP_K: '42' });
      const spy = jest.spyOn(embeddingIndex, 'searchByVector');
      await service.ask(ADMIN, 'q');
      expect(spy.mock.calls[0][2]).toBe(10);
    });

    it('RAG_TOP_K="5abc" is REJECTED -> default 5', async () => {
      const { service, embeddingIndex } = makeService({ RAG_TOP_K: '5abc' });
      const spy = jest.spyOn(embeddingIndex, 'searchByVector');
      await service.ask(ADMIN, 'q');
      expect(spy.mock.calls[0][2]).toBe(5);
    });

    it('RAG_TOP_K="7.5" (non-integer) is REJECTED -> default 5', async () => {
      const { service, embeddingIndex } = makeService({ RAG_TOP_K: '7.5' });
      const spy = jest.spyOn(embeddingIndex, 'searchByVector');
      await service.ask(ADMIN, 'q');
      expect(spy.mock.calls[0][2]).toBe(5);
    });

    it('RAG_TOP_K unset -> default 5', async () => {
      const { service, embeddingIndex } = makeService({});
      const spy = jest.spyOn(embeddingIndex, 'searchByVector');
      await service.ask(ADMIN, 'q');
      expect(spy.mock.calls[0][2]).toBe(5);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────
// boundAssistantContent — pure helper unit tests
// ─────────────────────────────────────────────────────────────────────

describe('boundAssistantContent (pure)', () => {
  const NONE = new Set<string>();

  it('returns "" for non-string input', () => {
    expect(boundAssistantContent(null, NONE)).toBe('');
    expect(boundAssistantContent(undefined, NONE)).toBe('');
    expect(boundAssistantContent(42, NONE)).toBe('');
    expect(boundAssistantContent({ answer: 'x' }, NONE)).toBe('');
  });

  it('passes ordinary text through unchanged when nothing needs sanitizing', () => {
    expect(
      boundAssistantContent('plain factual text', NONE),
    ).toBe('plain factual text');
  });

  it('truncates by Unicode codepoints (NOT UTF-16 code units) so non-BMP characters are not split into a lone surrogate', () => {
    // 🚀 (U+1F680) is a single codepoint that occupies 2 UTF-16 code units.
    // Build a string of 5 rockets repeated until length > MAX in code units
    // but well within MAX in codepoints.
    const ROCKET = '🚀';
    const repeats = MAX_ASSISTANT_CONTENT_LENGTH + 100;
    const oversized = ROCKET.repeat(repeats);
    expect(oversized.length).toBeGreaterThan(MAX_ASSISTANT_CONTENT_LENGTH);
    const out = boundAssistantContent(oversized, NONE);
    // Every codepoint must still be a complete rocket (no lone surrogates).
    const cps = Array.from(out);
    for (const cp of cps.slice(0, -1)) {
      expect(cp).toBe(ROCKET);
    }
    // The last codepoint is either '🚀' (no truncation occurred) or '…'
    // (truncation marker). Never an unpaired surrogate.
    const lastCp = cps[cps.length - 1];
    expect([ROCKET, '…']).toContain(lastCp);
  });

  it('truncates an oversized ASCII string with an ellipsis at MAX_ASSISTANT_CONTENT_LENGTH codepoints', () => {
    const oversized = 'A'.repeat(MAX_ASSISTANT_CONTENT_LENGTH * 2);
    const out = boundAssistantContent(oversized, NONE);
    expect(Array.from(out).length).toBe(MAX_ASSISTANT_CONTENT_LENGTH);
    expect(out.endsWith('…')).toBe(true);
  });

  it('escapes HTML metacharacters', () => {
    const out = boundAssistantContent(
      '<script>alert("x")</script> & more',
      NONE,
    );
    expect(out).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; more');
  });

  it.each([
    ['[SYSTEM]', '(SYSTEM)'],
    ['[CONTEXT]', '(CONTEXT)'],
    ['[USER]', '(USER)'],
    ['[CONTEXT_JSON]', '(CONTEXT_JSON)'],
    ['[/CONTEXT_JSON]', '(/CONTEXT_JSON)'],
    ['[USER_MESSAGE]', '(USER_MESSAGE)'],
    ['[/USER_MESSAGE]', '(/USER_MESSAGE)'],
  ])('neutralizes structural marker %s -> %s', (marker, neutered) => {
    const out = boundAssistantContent(`pre ${marker} post`, NONE);
    expect(out).not.toContain(marker);
    expect(out).toContain(neutered);
  });

  it('preserves citations to taskIds in the allowlist', () => {
    const allowed = new Set(['t-1', 'abc-def']);
    const out = boundAssistantContent(
      'See (task t-1) and (task abc-def).',
      allowed,
    );
    expect(out).toBe('See (task t-1) and (task abc-def).');
  });

  it('redacts citations to taskIds NOT in the allowlist', () => {
    const allowed = new Set(['t-1']);
    const out = boundAssistantContent(
      'See (task t-1) and (task t-stolen).',
      allowed,
    );
    expect(out).toBe('See (task t-1) and (task ?).');
  });

  it('redacts ALL citations when the allowlist is empty', () => {
    const out = boundAssistantContent(
      '(task a) (task b) (task c)',
      new Set<string>(),
    );
    expect(out).toBe('(task ?) (task ?) (task ?)');
  });

  // Round-4 LOW #1: the citation regex was case-sensitive lowercase only,
  // so a model emitting `(Task t-stolen)` or `(TASK t-stolen)` would
  // bypass the allowlist redaction. The fix makes the `task` keyword
  // case-insensitive AND tolerates inner whitespace.
  it('redacts case variants (Task X) and (TASK X) when the id is NOT in the allowlist', () => {
    const out = boundAssistantContent(
      'See (Task t-stolen) and (TASK t-other) for details.',
      new Set<string>(),
    );
    expect(out).not.toContain('t-stolen');
    expect(out).not.toContain('t-other');
    expect(out.match(/\(task \?\)/g)?.length).toBe(2);
  });

  it('preserves authorized citations regardless of case ((Task X) where X IS allowlisted)', () => {
    const out = boundAssistantContent(
      'See (Task t-1) and (TASK t-2).',
      new Set(['t-1', 't-2']),
    );
    // Authorized citations untouched — case preserved as the model wrote it.
    expect(out).toBe('See (Task t-1) and (TASK t-2).');
  });

  it('redacts citations with surrounding inner whitespace ( task   X )', () => {
    const out = boundAssistantContent(
      'See ( task t-stolen ) and (task   t-other) for details.',
      new Set<string>(),
    );
    expect(out).not.toContain('t-stolen');
    expect(out).not.toContain('t-other');
    expect(out.match(/\(task \?\)/g)?.length).toBe(2);
  });
});
