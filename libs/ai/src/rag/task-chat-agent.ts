import {
  getEffectiveOrgIds,
  type OrgLookup,
} from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  ChatAskResponse,
  TaskRef,
} from '@turbo-vets-init/data';
import type { EmbeddingIndexService } from '../embeddings/embedding-index.service';
import type { EmbeddingScope } from '../embeddings/embedding-store';
import type { ChatMessage, LlmClient } from '../llm/llm-client';
import {
  buildContextBlock,
  buildUserMessageBlock,
  RAG_SYSTEM_PROMPT,
  RAG_SYSTEM_PROMPT_VERSION,
  sanitizeUserMessage,
} from '../prompts/rag-system.prompt';

/**
 * Hydrated representation of a retrieved task. The chat agent receives the
 * full info so the [CONTEXT_JSON] block can be rendered for the LLM and
 * the `sources` JSON envelope can carry display-ready citations.
 */
export interface ChatTaskRef {
  id: string;
  title: string;
  snippet: string;
}

/**
 * RBAC scope shared by `EmbeddingIndexService.searchByVector` AND the
 * `TaskProvider` hydrator. Identical shape — exported as an alias so both
 * call sites in the agent receive the SAME object literal, eliminating
 * the desync risk a duplicate inline `{orgIds, role, userId}` would
 * introduce on a future refactor.
 */
export type TaskHydrationScope = EmbeddingScope;

/**
 * Bridge between the RBAC-filtered embedding matches (which carry only
 * IDs + similarity) and the full task content needed for grounding +
 * citation. apps/api wires this to a `Repository<Task>`-backed lookup
 * that re-applies the scope on its own (defense-in-depth).
 */
export interface TaskProvider {
  findManyByIds(
    ids: readonly string[],
    scope: TaskHydrationScope,
  ): Promise<Map<string, ChatTaskRef>>;
}

export interface CreateTaskChatAgentOptions {
  llm: LlmClient;
  embeddingIndex: EmbeddingIndexService;
  orgLookup: OrgLookup;
  taskProvider: TaskProvider;
  /**
   * Top-K retrieval count (REQ-AI-RAG-009). Defaults to 5 and is clamped
   * to [5, 10]. apps/api reads `RAG_TOP_K` from ConfigService and passes
   * the parsed value through.
   */
  topK?: number;
}

/**
 * One prior turn of the conversation forwarded by the dashboard for
 * `REQ-AI-FE-005` last-5 multi-turn memory. The agent sanitizes each
 * entry's `content` (neutralizing structural prompt markers) before it
 * lands in the LLM's `messages` array, so a malicious prior-turn cannot
 * smuggle a fake `[CONTEXT_JSON]` envelope.
 */
export interface TaskChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Hard cap on the number of prior turns the agent will include in the
 * prompt — five user+assistant pairs (REQ-AI-FE-005). Anything older is
 * sliced off server-side, even if a client forwards more.
 */
export const TASK_CHAT_HISTORY_TURN_CAP = 10;

export interface TaskChatRequest {
  user: AuthenticatedUser;
  message: string;
  /**
   * Optional last-5 multi-turn memory. Older turns are dropped server-
   * side at `TASK_CHAT_HISTORY_TURN_CAP`. Sanitized into the prompt
   * before reaching the LLM.
   */
  history?: readonly TaskChatHistoryTurn[];
  /**
   * Optional cancellation handle. When the signal fires the underlying
   * LLM stream stops yielding and the `chatStream` iterator closes —
   * threaded all the way to the OpenAI fetch on the real client so a
   * dropped SSE consumer does not leave tokens generating into nothing
   * (REC2-08 #3).
   */
  signal?: AbortSignal;
}

export interface TaskChatResult extends ChatAskResponse {
  /** Effective top-K used for this turn — surfaced for audit logging. */
  topK: number;
  /** Prompt template version used for this turn — surfaced for audit logging. */
  promptVersion: string;
}

/**
 * Result of `TaskChatAgent.chatStream`. The promise resolves AFTER the
 * RBAC-scoped retrieval step completes, so `sources` is already known
 * before any token leaves the LLM. `tokens` is the lazy LLM stream — the
 * caller is responsible for iterating it; iteration is what triggers the
 * LLM provider call.
 */
export interface TaskChatStreamResult {
  /** Citation-ready sources hydrated under the same scope used for retrieval. */
  sources: TaskRef[];
  /** Lazy AsyncIterable of LLM token strings. */
  tokens: AsyncIterable<string>;
  /** Effective top-K used for this turn. */
  topK: number;
  /** Prompt template version used for this turn. */
  promptVersion: string;
}

export interface TaskChatAgent {
  chat(request: TaskChatRequest): Promise<TaskChatResult>;
  /**
   * Streaming variant of `chat`. Performs RBAC retrieval first (so the
   * returned sources + scope are fixed before any LLM token is produced)
   * and returns a lazy token iterator alongside the sources.
   */
  chatStream(request: TaskChatRequest): Promise<TaskChatStreamResult>;
  /** The clamped, resolved top-K used by every chat() call. */
  readonly topK: number;
  /** The prompt template version every chat() call uses. */
  readonly promptVersion: string;
}

const DEFAULT_TOP_K = 5;
const MIN_TOP_K = 5;
const MAX_TOP_K = 10;

export function resolveTopK(requested: number | undefined): number {
  if (requested === undefined || Number.isNaN(requested)) return DEFAULT_TOP_K;
  return Math.min(MAX_TOP_K, Math.max(MIN_TOP_K, Math.trunc(requested)));
}

/**
 * Build a TaskChatAgent that:
 *  1. computes the requesting user's effective RBAC scope (orgIds + role + userId)
 *     ONCE — the same scope object feeds searchByVector and findManyByIds
 *  2. embeds the user message and queries the embedding index against that scope
 *  3. hydrates retrieved task IDs with the SAME scope re-applied (defense-in-depth)
 *  4. renders the [CONTEXT_JSON] / [USER_MESSAGE] structured prompt and calls the LLM
 *  5. returns `{answer, sources, topK, promptVersion}` with citations grounded
 *     in retrieved tasks
 *
 * The CRITICAL invariant per docs/issues/07-rag-chat-rbac.md is that
 * `searchByVector` is always called with the requester's scope BEFORE
 * any LLM call — verified at the call-args level by the unit spec.
 */
export function createTaskChatAgent(
  options: CreateTaskChatAgentOptions,
): TaskChatAgent {
  const topK = resolveTopK(options.topK);
  const promptVersion = RAG_SYSTEM_PROMPT_VERSION;

  /**
   * Shared RBAC-scoped retrieval + prompt-assembly step. Both `chat`
   * and `chatStream` call this so the searchByVector / hydrate path is
   * byte-identical between the JSON and SSE entry points — there is no
   * second retrieval seam for `?stream=1` to bypass.
   *
   * History (REC2-08 #2): the optional last-5 turns are sanitized via
   * `sanitizeUserMessage` (neutralizes structural prompt markers) and
   * placed BEFORE the structured current turn in the LLM `messages`
   * array. The agent enforces the 10-turn cap defensively even though
   * the controller's DTO already validates it.
   */
  async function retrieveAndBuildMessages(
    req: TaskChatRequest,
  ): Promise<{ sources: TaskRef[]; messages: ChatMessage[] }> {
    const { user, message } = req;
    const orgIds = await getEffectiveOrgIds(user, options.orgLookup);
    const scope: TaskHydrationScope = {
      orgIds,
      role: user.role,
      userId: user.userId,
    };

    const queryVector = await options.embeddingIndex.embedQuery(message);
    const matches = await options.embeddingIndex.searchByVector(
      queryVector,
      scope,
      topK,
    );

    const ids = matches.map((m) => m.taskId);
    const taskMap = await options.taskProvider.findManyByIds(ids, scope);
    const sources: TaskRef[] = [];
    for (const m of matches) {
      const t = taskMap.get(m.taskId);
      if (!t) continue;
      sources.push({
        taskId: t.id,
        title: t.title,
        snippet: t.snippet,
        similarity: m.similarity,
      });
    }

    // Structured prompt: JSON-fenced context + sanitized user-message
    // fence. JSON.stringify escapes user-controlled task title/snippet
    // automatically; sanitizeUserMessage neutralizes literal control
    // markers in the user's input.
    const userPrompt =
      `${buildContextBlock(
        sources.map((s) => ({
          taskId: s.taskId,
          title: s.title,
          snippet: s.snippet,
        })),
      )}\n\n${buildUserMessageBlock(message)}`;

    const messages: ChatMessage[] = [];
    const cappedHistory = sliceLastNTurns(
      req.history ?? [],
      TASK_CHAT_HISTORY_TURN_CAP,
    );
    for (const turn of cappedHistory) {
      // Defensive sanitize on BOTH roles: assistant turns we sent
      // earlier are already bounded, but a malicious client could
      // resubmit a fabricated assistant turn. user turns are
      // untrusted by definition. Marker neutralization is idempotent.
      messages.push({
        role: turn.role,
        content: sanitizeUserMessage(turn.content),
      });
    }
    messages.push({ role: 'user', content: userPrompt });

    return { sources, messages };
  }

  return {
    topK,
    promptVersion,
    async chat(req: TaskChatRequest): Promise<TaskChatResult> {
      const { sources, messages } = await retrieveAndBuildMessages(req);
      const llmResponse = await options.llm.chat({
        system: RAG_SYSTEM_PROMPT,
        messages,
        signal: req.signal,
      });

      return {
        answer: llmResponse.content,
        sources,
        topK,
        promptVersion,
      };
    },
    async chatStream(req: TaskChatRequest): Promise<TaskChatStreamResult> {
      const { sources, messages } = await retrieveAndBuildMessages(req);
      const tokens = options.llm.chatStream({
        system: RAG_SYSTEM_PROMPT,
        messages,
        signal: req.signal,
      });

      return { sources, tokens, topK, promptVersion };
    },
  };
}

/**
 * Return the last `n` turns of `history` (oldest -> newest order
 * preserved). When `history.length <= n` the input is returned
 * unchanged. Defensive guard against a non-conforming client that
 * forwards more turns than the controller validator caps at.
 */
function sliceLastNTurns(
  history: readonly TaskChatHistoryTurn[],
  n: number,
): readonly TaskChatHistoryTurn[] {
  if (history.length <= n) return history;
  return history.slice(history.length - n);
}
