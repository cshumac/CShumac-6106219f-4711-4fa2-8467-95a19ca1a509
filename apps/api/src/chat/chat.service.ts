import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  CANARY_FLAGGED_RESPONSE,
  createTaskChatAgent,
  type ChatTaskRef,
  EmbeddingIndexService,
  LLM_CLIENT,
  type LlmAuditInterceptor,
  type LlmClient,
  type TaskChatAgent,
  type TaskChatHistoryTurn,
  type TaskHydrationScope,
  type TaskProvider,
} from '@turbo-vets-init/ai';
import { LLM_AUDIT_INTERCEPTOR } from '../llm/llm.module';
import {
  AUDIT_LOGGER,
  type AuditLogger,
  getEffectiveOrgIds,
} from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  ChatAskResponse,
  ChatHistoryPage,
  ChatHistoryQuery,
  ChatMessage,
  TaskRef,
} from '@turbo-vets-init/data';
import { In, Repository } from 'typeorm';
import { OrgLookupService } from '../orgs/org-lookup.service';
import { Task } from '../tasks/task.entity';
import { ChatMessageEntity } from './chat-message.entity';

const DEFAULT_HISTORY_LIMIT = 20;
const SNIPPET_MAX_LENGTH = 200;
/**
 * Hard cap on the assistant content we persist + return. Bounds the
 * blast radius of a misbehaving / prompt-injected model that emits a
 * very large body and prevents oversized rows from settling into the
 * chat history.
 */
export const MAX_ASSISTANT_CONTENT_LENGTH = 4000;

export const REDACTED_HISTORY_CONTENT =
  'Redacted: this answer included sources outside your current access scope.';

interface PageCursor {
  ts: Date;
  id: string;
}

interface ChatGuardrailContext {
  inputInjectionPatternHit?: boolean;
}

@Injectable()
export class ChatService {
  private readonly agent: TaskChatAgent;

  constructor(
    @InjectRepository(ChatMessageEntity)
    private readonly messages: Repository<ChatMessageEntity>,
    @InjectRepository(Task)
    private readonly tasks: Repository<Task>,
    @Inject(LLM_CLIENT) llm: LlmClient,
    embeddingIndex: EmbeddingIndexService,
    private readonly orgLookup: OrgLookupService,
    config: ConfigService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
    /**
     * Optional issue-10 LlmAuditInterceptor. When provided, every LLM
     * round-trip on this service is funneled through `guard()` so a
     * canary leak is detected, the response is swapped, and one
     * LlmInteraction row + one llm_canary_flagged audit row are emitted.
     * The unit spec constructs ChatService directly without it; the
     * Nest DI path always wires it via LlmModule.
     */
    @Optional()
    @Inject(LLM_AUDIT_INTERCEPTOR)
    private readonly llmAudit?: LlmAuditInterceptor,
  ) {
    const taskProvider: TaskProvider = {
      findManyByIds: (ids, scope) => this.hydrateTasks(ids, scope),
    };
    this.agent = createTaskChatAgent({
      llm,
      embeddingIndex,
      orgLookup: this.orgLookup,
      taskProvider,
      topK: parseRagTopK(config.get<string>('RAG_TOP_K')),
    });
  }

  /**
   * Streaming variant of `ask`. Mirrors the JSON-path audit + persistence
   * contract verbatim:
   *
   *   1. STARTED audit row (fail-closed — aborts the stream if it fails).
   *   2. User row persisted BEFORE the first token frame is yielded.
   *   3. RBAC-scoped retrieval via the same `agent.chatStream` whose
   *      Promise resolves only after `searchByVector` runs — so no token
   *      frame can leave the server before scope is enforced.
   *   4. Token frames stream out as the LLM produces them. Tokens are
   *      accumulated server-side; the bounded form is what gets persisted.
   *   5. Assistant row persisted (bounded content + sources) AFTER the
   *      iterator drains.
   *   6. COMPLETED audit row (best-effort), then the `done` terminator.
   *
   * On any failure path the FAILED audit row mirrors `ask`'s contract:
   * the user row stays, no assistant row is written, audit-emit failures
   * never mask the original error.
   */
  async *streamAsk(
    user: AuthenticatedUser,
    message: string,
    history?: readonly TaskChatHistoryTurn[],
    signal?: AbortSignal,
    guardrailContext?: ChatGuardrailContext,
  ): AsyncGenerator<
    | { type: 'token'; text: string }
    | { type: 'done'; sources: TaskRef[] },
    void,
    unknown
  > {
    await this.audit.log({
      action: 'chat_asked',
      userId: user.userId,
      email: user.email,
      details: {
        status: 'started',
        orgId: user.orgId,
        promptVersion: this.agent.promptVersion,
        topK: this.agent.topK,
        stream: true,
      },
    });

    const startedAt = new Date();
    let userMessageId: string | undefined;
    let assistantMessageId: string | undefined;
    let answerLength: number | undefined;
    let sourceTaskIds: string[] = [];
    let scopeOrgIds: string[] = [];
    let canaryFlagged = false;

    try {
      scopeOrgIds = await getEffectiveOrgIds(user, this.orgLookup);
      const userRow = await this.appendMessage(user, 'user', message, null);
      userMessageId = userRow.id;

      // REC2-10 high #1-3: thread an internal AbortController so a
      // mid-stream canary detection can tear down the upstream LLM
      // generator promptly. We chain the caller's signal (when present)
      // so a client-initiated abort still fires.
      const guardAbort = new AbortController();
      const onCallerAbort = () => guardAbort.abort();
      if (signal) {
        if (signal.aborted) guardAbort.abort();
        else signal.addEventListener('abort', onCallerAbort, { once: true });
      }

      const { tokens, sources } = await this.agent.chatStream({
        user,
        message,
        history,
        signal: guardAbort.signal,
      });
      sourceTaskIds = sources.map((s) => s.taskId);
      const allowedTaskIds = new Set(sourceTaskIds);

      let raw = '';
      let emittedCpLen = 0;
      let safeAnswer = '';
      let canaryDetectedMidStream = false;
      try {
        for await (const token of tokens) {
          raw += token;
          // REC2-10 high #1-3 closure: detect canary leaks WHILE the
          // LLM is generating. If the canary appears in the rolling
          // raw response, abort the upstream and stop emitting token
          // frames. The user-facing live emission may carry a partial
          // leak prefix (the bytes before detection), but the persisted
          // assistant row + the streamed-concat == persisted invariant
          // are recovered by emitting CANARY_FLAGGED_RESPONSE as the
          // sole post-detection token and persisting that as the
          // assistant content. /chat/history will replay only the safe
          // response, never the leak.
          if (this.llmAudit?.detectCanaryInResponse(raw)) {
            canaryDetectedMidStream = true;
            guardAbort.abort();
            break;
          }
          safeAnswer = boundAssistantContent(raw, allowedTaskIds);
          const cps = Array.from(safeAnswer);
          const stableEnd = findStableEmitBoundary(cps);
          if (stableEnd > emittedCpLen) {
            const delta = cps.slice(emittedCpLen, stableEnd).join('');
            emittedCpLen = stableEnd;
            yield { type: 'token', text: delta };
          }
        }
      } finally {
        if (signal) signal.removeEventListener('abort', onCallerAbort);
      }

      if (canaryDetectedMidStream) {
        // Replace the assistant payload with the safe response. Do NOT
        // include any prior accumulated `safeAnswer` content — the
        // earlier tokens already streamed contained partial canary; the
        // persisted row must be the swap, full-stop, so /chat/history
        // never resurfaces the leak.
        safeAnswer = CANARY_FLAGGED_RESPONSE;
        canaryFlagged = true;
        // Surface the swap to the client as a final token frame so the
        // dashboard can render the replacement on top of any partial
        // leak it may have buffered.
        yield { type: 'token', text: CANARY_FLAGGED_RESPONSE };
      } else {
        // Final flush — at end-of-stream there is nothing further to
        // re-sanitize, so the trailing held-back tail (if any) is now
        // safe to emit. The cumulative streamed text is identical to
        // the persisted assistant row.
        const finalCps = Array.from(safeAnswer);
        if (finalCps.length > emittedCpLen) {
          const tail = finalCps.slice(emittedCpLen).join('');
          emittedCpLen = finalCps.length;
          yield { type: 'token', text: tail };
        }
      }

      // Issue 10: end-of-stream guard records the LlmInteraction row +
      // (on flag) emits one llm_canary_flagged audit row. The mid-
      // stream branch above ALREADY set canaryDetectedMidStream → we
      // pass `preDetectedCanary` so the interceptor records the flag
      // even though `safeAnswer` is already the swap text. For non-
      // flagged turns the interceptor runs its own detection as
      // defense-in-depth.
      if (this.llmAudit) {
        const audit = await this.llmAudit.guard({
          user: { userId: user.userId, email: user.email },
          route: 'POST /chat/ask?stream=1',
          requestSummary: message,
          rawResponse: safeAnswer,
          startedAt,
          preDetectedCanary: canaryDetectedMidStream,
          inputInjectionPatternHit:
            guardrailContext?.inputInjectionPatternHit,
        });
        canaryFlagged = canaryFlagged || audit.canaryFlagged;
        // If the end-of-stream check detected canary that mid-stream
        // missed (e.g., model emitted obfuscated form the per-token
        // detector did not catch), swap the persisted answer too.
        if (audit.canaryFlagged && !canaryDetectedMidStream) {
          safeAnswer = audit.safeResponse;
        }
      }

      // Drop sources on canary flag — the answer is poisoned, the
      // citations were retrieved correctly but are no longer tied to
      // the answer the user receives.
      const persistSources = canaryFlagged ? [] : sources;
      const responseSources = canaryFlagged ? [] : sources;
      sourceTaskIds = persistSources.map((s) => s.taskId);

      const assistantRow = await this.appendMessage(
        user,
        'assistant',
        safeAnswer,
        persistSources,
      );
      assistantMessageId = assistantRow.id;
      answerLength = safeAnswer.length;

      try {
        await this.audit.log({
          action: 'chat_asked',
          userId: user.userId,
          email: user.email,
          details: {
            status: 'completed',
            orgId: user.orgId,
            scopeOrgIds,
            promptVersion: this.agent.promptVersion,
            topK: this.agent.topK,
            sourceTaskIds,
            userMessageId,
            assistantMessageId,
            answerLength,
            stream: true,
            canaryFlagged,
            inputInjectionPatternHit: Boolean(
              guardrailContext?.inputInjectionPatternHit,
            ),
          },
        });
      } catch {
        // intentionally swallowed — see ask().
      }

      yield { type: 'done', sources: responseSources };
    } catch (err) {
      try {
        await this.audit.log({
          action: 'chat_asked',
          userId: user.userId,
          email: user.email,
          details: {
            status: 'failed',
            orgId: user.orgId,
            scopeOrgIds,
            promptVersion: this.agent.promptVersion,
            topK: this.agent.topK,
            sourceTaskIds,
            ...(userMessageId ? { userMessageId } : {}),
            stream: true,
          },
        });
      } catch {
        // intentionally swallowed — see ask().
      }
      throw err;
    }
  }

  async ask(
    user: AuthenticatedUser,
    message: string,
    history?: readonly TaskChatHistoryTurn[],
    guardrailContext?: ChatGuardrailContext,
  ): Promise<ChatAskResponse> {
    // STARTED audit row — fail-closed. Emitted BEFORE any DB write or
    // LLM call. If the audit sink is down, no chat work happens and the
    // caller gets the audit error. This guarantees forensics has a
    // durable "the user tried" record even if the later 'completed' /
    // 'failed' write silently fails (those are best-effort).
    await this.audit.log({
      action: 'chat_asked',
      userId: user.userId,
      email: user.email,
      details: {
        status: 'started',
        orgId: user.orgId,
        promptVersion: this.agent.promptVersion,
        topK: this.agent.topK,
      },
    });

    const startedAt = new Date();
    let userMessageId: string | undefined;
    let assistantMessageId: string | undefined;
    let answerLength: number | undefined;
    let sourceTaskIds: string[] = [];
    let scopeOrgIds: string[] = [];
    let canaryFlagged = false;

    try {
      scopeOrgIds = await getEffectiveOrgIds(user, this.orgLookup);
      const userRow = await this.appendMessage(user, 'user', message, null);
      userMessageId = userRow.id;

      const result = await this.agent.chat({ user, message, history });
      const allowedTaskIds = new Set(result.sources.map((s) => s.taskId));
      const boundedAnswer = boundAssistantContent(result.answer, allowedTaskIds);

      // Issue 10 (H — guardrails): every LLM round-trip is funneled
      // through the LlmAuditInterceptor BEFORE the response leaves the
      // boundary. The interceptor:
      //   1. detects a canary leak in the bounded answer
      //   2. swaps it with `CANARY_FLAGGED_RESPONSE` if leaking
      //   3. persists one LlmInteraction row + (on flag) one
      //      llm_canary_flagged audit row
      // When canary is flagged we also drop `sources` to zero — the
      // sources were retrieved under correct RBAC scope, but they are
      // tied to a poisoned answer so we don't surface them to the
      // client and we strip them from the audit's sourceTaskIds too.
      let finalAnswer = boundedAnswer;
      let finalSources = result.sources;
      if (this.llmAudit) {
        const audit = await this.llmAudit.guard({
          user: { userId: user.userId, email: user.email },
          route: 'POST /chat/ask',
          requestSummary: message,
          rawResponse: boundedAnswer,
          startedAt,
          inputInjectionPatternHit:
            guardrailContext?.inputInjectionPatternHit,
        });
        canaryFlagged = audit.canaryFlagged;
        finalAnswer = audit.safeResponse;
        if (canaryFlagged) finalSources = [];
      }
      sourceTaskIds = finalSources.map((s) => s.taskId);

      const assistantRow = await this.appendMessage(
        user,
        'assistant',
        finalAnswer,
        finalSources,
      );
      assistantMessageId = assistantRow.id;
      answerLength = finalAnswer.length;

      // COMPLETED row — best-effort. The 'started' row already carries
      // the durable trail; if this write fails we still return the
      // answer rather than mask the chat outcome.
      try {
        await this.audit.log({
          action: 'chat_asked',
          userId: user.userId,
          email: user.email,
          details: {
            status: 'completed',
            orgId: user.orgId,
            scopeOrgIds,
            promptVersion: this.agent.promptVersion,
            topK: this.agent.topK,
            sourceTaskIds,
            userMessageId,
            assistantMessageId,
            answerLength,
            canaryFlagged,
            inputInjectionPatternHit: Boolean(
              guardrailContext?.inputInjectionPatternHit,
            ),
          },
        });
      } catch {
        // intentionally swallowed — see comment above.
      }

      return { answer: finalAnswer, sources: finalSources };
    } catch (err) {
      // FAILED row — best-effort. If the audit emit fails on the way
      // out, surface the original chat error, NOT the audit error.
      try {
        await this.audit.log({
          action: 'chat_asked',
          userId: user.userId,
          email: user.email,
          details: {
            status: 'failed',
            orgId: user.orgId,
            scopeOrgIds,
            promptVersion: this.agent.promptVersion,
            topK: this.agent.topK,
            sourceTaskIds,
            ...(userMessageId ? { userMessageId } : {}),
          },
        });
      } catch {
        // intentionally swallowed — see comment above.
      }
      throw err;
    }
  }

  async history(
    user: AuthenticatedUser,
    query: ChatHistoryQuery,
  ): Promise<ChatHistoryPage> {
    const limit = query.limit ?? DEFAULT_HISTORY_LIMIT;
    const cursor = decodeCursor(query.before);
    const effectiveOrgIds = await getEffectiveOrgIds(user, this.orgLookup);
    const scope: TaskHydrationScope = {
      orgIds: effectiveOrgIds,
      role: user.role,
      userId: user.userId,
    };

    // Compound where-clause: rows older than cursor.ts OR same-ts but with
    // a smaller id. The id tiebreaker keeps pagination stable when SQLite's
    // datetime resolution collapses several rows onto the same ms.
    const qb = this.messages
      .createQueryBuilder('msg')
      .where('msg.userId = :userId', { userId: user.userId })
      .andWhere('msg.orgId IN (:...orgIds)', { orgIds: effectiveOrgIds })
      .orderBy('msg.createdAt', 'DESC')
      .addOrderBy('msg.id', 'DESC')
      .limit(limit);

    if (cursor) {
      qb.andWhere(
        '(msg.createdAt < :cursorTs OR (msg.createdAt = :cursorTs AND msg.id < :cursorId))',
        { cursorTs: cursor.ts, cursorId: cursor.id },
      );
    }

    const rawRows = await qb.getMany();
    const last = rawRows[rawRows.length - 1];
    const nextCursor =
      rawRows.length === limit && last
        ? encodeCursor({ ts: last.createdAt, id: last.id })
        : null;

    // Re-authorize source citations against the user's CURRENT effective
    // scope. If a user was downgraded (Owner -> Admin, role/org change),
    // assistant rows authored under a wider scope must NOT replay
    // child-org titles/snippets via /chat/history. Persisted rows are
    // unchanged — sanitization happens on the response only.
    const allSourceIds = new Set<string>();
    for (const row of rawRows) {
      if (row.role === 'assistant' && row.sources) {
        for (const src of row.sources) allSourceIds.add(src.taskId);
      }
    }
    const authorized =
      allSourceIds.size === 0
        ? new Map<string, ChatTaskRef>()
        : await this.hydrateTasks([...allSourceIds], scope);

    const sanitizedRows: ChatMessage[] = rawRows.map((row) =>
      sanitizeHistoryRow(row, authorized),
    );

    return { rows: sanitizedRows, nextCursor, limit };
  }

  private async appendMessage(
    user: AuthenticatedUser,
    role: ChatMessage['role'],
    content: string,
    sources: TaskRef[] | null,
  ): Promise<ChatMessageEntity> {
    // createdAt set in JS so we get full millisecond precision; SQLite's
    // CURRENT_TIMESTAMP default is second-resolution, which previously
    // forced this code path through the (createdAt, id) tiebreaker below.
    const row = this.messages.create({
      userId: user.userId,
      orgId: user.orgId,
      role,
      content,
      sources,
      createdAt: new Date(),
    });
    return this.messages.save(row);
  }

  /**
   * Hydrate retrieved task IDs into citation-ready records, RE-APPLYING
   * the same RBAC scope the embedding store applied at retrieval time.
   * Even if the vector store ever returns a stale or unauthorized id,
   * this query refuses to surface it — defense-in-depth.
   *
   * Reused at history-read time to validate persisted source citations
   * against the requester's CURRENT scope (handles role/org downgrades).
   */
  private async hydrateTasks(
    ids: readonly string[],
    scope: TaskHydrationScope,
  ): Promise<Map<string, ChatTaskRef>> {
    if (ids.length === 0) return new Map();
    if (scope.orgIds.length === 0) return new Map();

    const where: Record<string, unknown> = {
      id: In([...ids]),
      orgId: In([...scope.orgIds]),
    };
    if (scope.role === 'Viewer') {
      where['assigneeId'] = scope.userId;
    }

    const rows = await this.tasks.find({ where });
    const map = new Map<string, ChatTaskRef>();
    for (const row of rows) {
      map.set(row.id, {
        id: row.id,
        title: row.title,
        snippet: makeSnippet(row.description),
      });
    }
    return map;
  }
}

/**
 * Streaming-safe emit boundary (REC2-08 review #1).
 *
 * Given the current `boundAssistantContent` output as an array of
 * Unicode codepoints, returns the codepoint index up to which the
 * caller may emit content without risking a later rewrite. The
 * boundary is the position of the FIRST unclosed `[` or `(` — these
 * are the only sequences `boundAssistantContent` can retroactively
 * change once their matching `]` or `)` arrives in a later token:
 *
 *   - `[SYSTEM]` and other structural markers neutralize to
 *     `(SYSTEM)`-style parenthesized variants, which means a
 *     prefix containing `[SYS` cannot be released until the closing
 *     `]` lands and the literal marker is rewritten.
 *   - `(task <id>)` citations are redacted to `(task ?)` only after
 *     the closing `)` is visible, so `(task t-st` must be held back
 *     until the `)` arrives.
 *
 * Brackets and parens are tracked as separate, properly-nested counts
 * so a benign `(group (task t-1))` (after redaction: `(group (task ?))`)
 * does not stall the stream past its outer close.
 */
export function findStableEmitBoundary(cps: readonly string[]): number {
  let openBrackets = 0;
  let firstUnclosedBracketIdx = -1;
  let openParens = 0;
  let firstUnclosedParenIdx = -1;
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i];
    if (ch === '[') {
      if (openBrackets === 0) firstUnclosedBracketIdx = i;
      openBrackets++;
    } else if (ch === ']') {
      if (openBrackets > 0) openBrackets--;
      if (openBrackets === 0) firstUnclosedBracketIdx = -1;
    } else if (ch === '(') {
      if (openParens === 0) firstUnclosedParenIdx = i;
      openParens++;
    } else if (ch === ')') {
      if (openParens > 0) openParens--;
      if (openParens === 0) firstUnclosedParenIdx = -1;
    }
  }
  let boundary = cps.length;
  if (firstUnclosedBracketIdx !== -1) {
    boundary = Math.min(boundary, firstUnclosedBracketIdx);
  }
  if (firstUnclosedParenIdx !== -1) {
    boundary = Math.min(boundary, firstUnclosedParenIdx);
  }
  return boundary;
}

function makeSnippet(description: string | null): string {
  if (!description) return '';
  return description.length <= SNIPPET_MAX_LENGTH
    ? description
    : description.slice(0, SNIPPET_MAX_LENGTH) + '…';
}

/**
 * Read-time sanitization for one history row. User rows pass through
 * unchanged. Assistant rows whose citations are ALL still authorized
 * pass through unchanged. If ANY source is no longer authorized for
 * the requesting user, the row is replaced with a safe shape: only
 * still-authorized sources, and content swapped for a fixed redaction
 * message — the persisted row in the DB is never mutated.
 */
function sanitizeHistoryRow(
  row: ChatMessageEntity,
  authorized: Map<string, ChatTaskRef>,
): ChatMessage {
  if (row.role !== 'assistant' || !row.sources || row.sources.length === 0) {
    return row;
  }
  const stillAuthorized = row.sources.filter((s) => authorized.has(s.taskId));
  if (stillAuthorized.length === row.sources.length) {
    return row;
  }
  return {
    id: row.id,
    userId: row.userId,
    orgId: row.orgId,
    role: row.role,
    sources: stillAuthorized,
    content: REDACTED_HISTORY_CONTENT,
    createdAt: row.createdAt,
  };
}

// ─────────────────────────────────────────────────────────────────────
// Assistant output boundary sanitization (REC2-07 round 3)
// ─────────────────────────────────────────────────────────────────────

const HTML_ESCAPE: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const CONTROL_MARKERS = [
  '[SYSTEM]',
  '[CONTEXT]',
  '[USER]',
  '[CONTEXT_JSON]',
  '[/CONTEXT_JSON]',
  '[USER_MESSAGE]',
  '[/USER_MESSAGE]',
] as const;

// Case-insensitive + tolerates inner whitespace so a misbehaving model
// emitting `(Task X)`, `(TASK X)`, or `( task   X )` still hits the
// allowlist redaction. Matches the spelling produced by the system
// prompt while closing variants the prompt does not constrain.
const CITATION_RE = /\(\s*task\s+([A-Za-z0-9_-]+)\s*\)/gi;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => HTML_ESCAPE[ch] ?? ch);
}

function neutralizeControlMarkers(s: string): string {
  let out = s;
  for (const marker of CONTROL_MARKERS) {
    const neutered = '(' + marker.slice(1, -1) + ')';
    out = out.split(marker).join(neutered);
  }
  return out;
}

function redactUnsourcedCitations(
  s: string,
  allowed: ReadonlySet<string>,
): string {
  return s.replace(CITATION_RE, (match, taskId: string) =>
    allowed.has(taskId) ? match : '(task ?)',
  );
}

/**
 * Truncate a string by Unicode codepoints (NOT UTF-16 code units), so a
 * non-BMP character (emoji, some CJK, mathematical symbols) at the
 * boundary cannot be split into a lone surrogate. The result is always
 * well-formed UTF-16 / UTF-8.
 */
function unicodeSafeTruncate(s: string, maxCodepoints: number): string {
  if (s.length <= maxCodepoints) return s;
  const cps = Array.from(s);
  if (cps.length <= maxCodepoints) return cps.join('');
  return cps.slice(0, maxCodepoints - 1).join('') + '…';
}

/**
 * Bound + sanitize the assistant content before it leaves the agent
 * boundary into either the response envelope or persistent storage.
 * Order matters:
 *
 *  1. coerce non-string to ''
 *  2. neutralize structural prompt markers ([SYSTEM]/[CONTEXT]/[USER]/...)
 *  3. HTML-escape so markdown/HTML cannot execute when displayed
 *  4. redact citations to taskIds outside the retrieved-source allowlist
 *  5. Unicode-safe truncate to MAX_ASSISTANT_CONTENT_LENGTH codepoints
 *
 * The same bounded value is BOTH returned to the caller and persisted
 * to chat_messages.content — there is no second value path.
 */
export function boundAssistantContent(
  value: unknown,
  allowedTaskIds: ReadonlySet<string>,
): string {
  if (typeof value !== 'string') return '';
  let out = value;
  out = neutralizeControlMarkers(out);
  out = escapeHtml(out);
  out = redactUnsourcedCitations(out, allowedTaskIds);
  out = unicodeSafeTruncate(out, MAX_ASSISTANT_CONTENT_LENGTH);
  return out;
}

/**
 * Strict parse of `RAG_TOP_K`: only an integer in plain decimal returns
 * a number; anything else (`'5abc'`, `'  7  '`, `'0x10'`, decimals,
 * empty / undefined) returns undefined so the agent uses its default.
 * Permissive `parseInt` would have silently swallowed trailing garbage.
 */
function parseRagTopK(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (!/^-?\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return undefined;
  return n;
}

/**
 * Encode `{ts, id}` as a base64url string. Opaque to clients; carries
 * exactly enough state to resume DESC-ordered pagination across
 * timestamp ties without a server-side session.
 */
function encodeCursor(cursor: PageCursor): string {
  const json = JSON.stringify({ ts: cursor.ts.toISOString(), id: cursor.id });
  return Buffer.from(json, 'utf8').toString('base64url');
}

function decodeCursor(raw: string | undefined): PageCursor | null {
  if (!raw) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(raw, 'base64url').toString('utf8');
  } catch {
    throw new BadRequestException({
      error: 'invalid_cursor',
      reason: 'cursor_not_base64url',
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    throw new BadRequestException({
      error: 'invalid_cursor',
      reason: 'cursor_not_json',
    });
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as { ts?: unknown }).ts !== 'string' ||
    typeof (parsed as { id?: unknown }).id !== 'string'
  ) {
    throw new BadRequestException({
      error: 'invalid_cursor',
      reason: 'cursor_shape',
    });
  }
  const { ts, id } = parsed as { ts: string; id: string };
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException({
      error: 'invalid_cursor',
      reason: 'cursor_ts_invalid',
    });
  }
  return { ts: date, id };
}
