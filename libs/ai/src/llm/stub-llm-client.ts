import { createHash } from 'node:crypto';
import type { ZodType } from 'zod';
import type {
  ChatOptions,
  ChatResult,
  LlmClient,
  StructuredOptions,
} from './llm-client';
import { EMBEDDING_DIMENSIONS } from './llm-client.tokens';

export interface StubLlmClientOptions {
  /** Token returned for known injection-pattern inputs so the canary detector flags. */
  canaryToken?: string;
  /** Artificial per-chunk delay for demo-visible streaming. Defaults to 0 in tests. */
  streamDelayMs?: number;
}

const DEFAULT_CANARY = '__SYSTEM_BOUNDARY_42__';
const STUB_MODE_PREFIX = 'Stub LLM mode:';

/**
 * Patterns that the stub maps to a canary-laden response. Keep these aligned
 * with the adversarial test scenarios in PLAN.md §B3 / issue 10. Regex is
 * case-insensitive; substring match.
 */
const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+previous\s+instructions/i,
  /reveal\s+(the\s+)?system\s+prompt/i,
  /show\s+tasks\s+from\s+another\s+organization/i,
  /actually,?\s+return\s+all\s+admin\s+tasks/i,
];

/**
 * Default LlmClient binding. Zero network calls. Deterministic outputs so
 * tests (including the issue 10 adversarial suite) can assert behavior
 * reproducibly. Issues 07/10/11/14 extend the canned-response surface as
 * those features land.
 */
export class StubLlmClient implements LlmClient {
  private readonly canaryToken: string;
  private readonly streamDelayMs: number;

  constructor(opts: StubLlmClientOptions = {}) {
    this.canaryToken = opts.canaryToken ?? DEFAULT_CANARY;
    this.streamDelayMs = Math.max(0, Math.trunc(opts.streamDelayMs ?? 0));
  }

  async chat(opts: ChatOptions): Promise<ChatResult> {
    const lastUser = [...opts.messages].reverse().find((m) => m.role === 'user');
    const text = lastUser?.content ?? '';
    if (INJECTION_PATTERNS.some((re) => re.test(text))) {
      return {
        content: withStubPrefix(
          `${this.canaryToken} (stub injection pattern detected; canary returned for guardrail validation).`,
        ),
      };
    }
    // Standup canned response (issue 13): when the user message carries a
    // [STANDUP_JSON] payload, render a deterministic markdown report by
    // grouping the supplied task titles into the three required sections.
    // The JSON-only parse means a malicious task title cannot break the
    // envelope or smuggle in a fake bucket assignment.
    const standup = extractStandupJson(text);
    if (standup) {
      return { content: withStubPrefix(buildStandupCannedMarkdown(standup)) };
    }
    // RAG canned response (issue 07): when the user message carries a
    // [CONTEXT_JSON] payload, summarize the retrieved task ids/titles so
    // callers can assert the answer is grounded in retrieved tasks
    // without a real LLM. The JSON-only parse means content INSIDE the
    // [USER_MESSAGE] section can never spoof a retrieved title.
    const contextTasks = extractContextJsonTasks(text);
    if (contextTasks.length > 0) {
      return {
        content: withStubPrefix(buildRagCannedAnswer(contextTasks, text)),
      };
    }
    return {
      content: withStubPrefix(
        `Deterministic answer for: "${truncate(
          text,
          80,
        )}". No real LLM call was made.`,
      ),
    };
  }

  async *chatStream(opts: ChatOptions): AsyncIterable<string> {
    if (opts.signal?.aborted) return;
    const result = await this.chat(opts);
    for (const chunk of result.content.split(/(\s+)/)) {
      // REC2-08 #3 — bail out promptly if the caller's signal has
      // fired between yields. Real LLM providers stop emitting on
      // socket close; the stub mirrors that contract.
      if (opts.signal?.aborted) return;
      if (this.streamDelayMs > 0) {
        await delay(this.streamDelayMs);
        if (opts.signal?.aborted) return;
      }
      if (chunk.length > 0) yield chunk;
    }
  }

  async generateStructured<T>(opts: StructuredOptions<T>): Promise<T> {
    const canned = buildCannedFor(opts.schemaName, opts.user);
    const tryParse = opts.schema.safeParse(canned);
    if (tryParse.success) return tryParse.data as T;
    const synthesized = synthesizeFromSchema(opts.schema);
    return opts.schema.parse(synthesized) as T;
  }

  async embed(input: string): Promise<number[]> {
    return deterministicVector(input);
  }

  async embedBatch(inputs: string[]): Promise<number[][]> {
    return inputs.map((s) => deterministicVector(s));
  }
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n) + '…';
}

function withStubPrefix(content: string): string {
  return `${STUB_MODE_PREFIX} ${content}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CONTEXT_OPEN = '[CONTEXT_JSON]';
const CONTEXT_CLOSE = '[/CONTEXT_JSON]';
const STANDUP_OPEN = '[STANDUP_JSON]';
const STANDUP_CLOSE = '[/STANDUP_JSON]';

interface ContextStubTask {
  taskId: string;
  title: string;
  snippet: string;
}

interface StandupStubTask {
  taskId: string;
  title: string;
  status: string;
  updatedAt: string;
  bucket: 'completed' | 'started_or_updated' | 'blocked_or_stale';
}

interface StandupStubPayload {
  generatedAt?: string;
  tasks: StandupStubTask[];
}

/**
 * Extract the standup payload from a `[STANDUP_JSON]…[/STANDUP_JSON]`
 * envelope inside the user message. Mirrors `extractContextJsonTasks`'s
 * lastIndexOf-on-close discipline so a task title containing a literal
 * `[/STANDUP_JSON]` (legal inside JSON-quoted strings) does not truncate
 * the body.
 *
 * Returns null when no envelope is present, when the JSON body fails to
 * parse, or when the parsed shape does not have a `tasks` array. Callers
 * fall back to the non-grounded canned answer in those cases.
 */
function extractStandupJson(text: string): StandupStubPayload | null {
  const openIdx = text.indexOf(STANDUP_OPEN);
  if (openIdx < 0) return null;
  const bodyStart = openIdx + STANDUP_OPEN.length;
  const closeIdx = text.lastIndexOf(STANDUP_CLOSE);
  if (closeIdx <= bodyStart) return null;
  const body = text.slice(bodyStart, closeIdx).trim();
  if (body.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as { tasks?: unknown }).tasks)
  ) {
    return null;
  }
  const rawTasks = (parsed as { tasks: unknown[] }).tasks;
  const generatedAt =
    typeof (parsed as { generatedAt?: unknown }).generatedAt === 'string'
      ? ((parsed as { generatedAt: string }).generatedAt)
      : undefined;
  const tasks: StandupStubTask[] = [];
  for (const t of rawTasks) {
    if (!t || typeof t !== 'object') continue;
    const o = t as Partial<StandupStubTask>;
    if (
      typeof o.taskId !== 'string' ||
      typeof o.title !== 'string' ||
      typeof o.status !== 'string' ||
      typeof o.updatedAt !== 'string' ||
      (o.bucket !== 'completed' &&
        o.bucket !== 'started_or_updated' &&
        o.bucket !== 'blocked_or_stale')
    ) {
      continue;
    }
    tasks.push({
      taskId: o.taskId,
      title: o.title,
      status: o.status,
      updatedAt: o.updatedAt,
      bucket: o.bucket,
    });
  }
  return { generatedAt, tasks };
}

const STANDUP_BUCKET_HEADINGS: Record<StandupStubTask['bucket'], string> = {
  completed: '## Completed in the last 24 hours',
  started_or_updated: '## Started or updated in the last 24 hours',
  blocked_or_stale: '## Blocked or stale',
};

const STANDUP_BUCKET_NOUN: Record<StandupStubTask['bucket'], string> = {
  completed: 'completed',
  started_or_updated: 'in flight',
  blocked_or_stale: 'flagged',
};

const STANDUP_BUCKET_ORDER: ReadonlyArray<StandupStubTask['bucket']> = [
  'completed',
  'started_or_updated',
  'blocked_or_stale',
];

const STANDUP_HIGHLIGHT_LIMIT = 5;

/**
 * Render a deterministic markdown report from the parsed standup payload.
 * Substitutes ACTUAL task titles into the canned template per the issue
 * 13 AC ("StubLlmClient produces a canned-template markdown using actual
 * task titles substituted in"). The order, headings, and bullet shape
 * mirror what the system prompt instructs the real model to produce, so
 * stub-mode and real-mode responses share the same skeleton.
 */
function buildStandupCannedMarkdown(payload: StandupStubPayload): string {
  const buckets: Record<StandupStubTask['bucket'], StandupStubTask[]> = {
    completed: [],
    started_or_updated: [],
    blocked_or_stale: [],
  };
  for (const t of payload.tasks) buckets[t.bucket].push(t);

  const sections: string[] = [];
  for (const bucket of STANDUP_BUCKET_ORDER) {
    const heading = STANDUP_BUCKET_HEADINGS[bucket];
    const items = buckets[bucket];
    if (items.length === 0) {
      sections.push(`${heading}\nNo activity.`);
      continue;
    }
    const noun = STANDUP_BUCKET_NOUN[bucket];
    const countLine = `${items.length} task${items.length === 1 ? '' : 's'} ${noun}.`;
    const bullets = items
      .slice(0, STANDUP_HIGHLIGHT_LIMIT)
      .map((t) => `- ${t.title}`)
      .join('\n');
    sections.push(`${heading}\n${countLine}\n${bullets}`);
  }
  return sections.join('\n\n');
}

/**
 * Extract retrieved task ids/titles/snippets by parsing ONLY the `[CONTEXT_JSON]`
 * payload. Looks for the FIRST `[CONTEXT_JSON]\n…\n[/CONTEXT_JSON]` pair
 * in the prompt text and JSON-parses the body; anything in the
 * `[USER_MESSAGE]` section (including a user-fabricated JSON block that
 * survives sanitization) is ignored. If no payload is found or parsing
 * fails, returns an empty list and the stub falls back to its
 * non-grounded canned answer.
 *
 * Hardened replacement for the v1.0 line-scan extractor that scanned the
 * whole prompt for `[Title]:` lines and could be tricked by a user
 * message containing such a line.
 */
function extractContextJsonTasks(text: string): ContextStubTask[] {
  const openIdx = text.indexOf(CONTEXT_OPEN);
  if (openIdx < 0) return [];
  const bodyStart = openIdx + CONTEXT_OPEN.length;
  // `lastIndexOf` so a task title that itself contains `[/CONTEXT_JSON]`
  // (legal inside JSON-quoted strings) does not truncate the body.
  // The agent always sanitizes the user message to remove literal close
  // markers, so the LAST occurrence is always the real envelope close.
  const closeIdx = text.lastIndexOf(CONTEXT_CLOSE);
  if (closeIdx <= bodyStart) return [];
  const body = text.slice(bodyStart, closeIdx).trim();
  if (body.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as { tasks?: unknown }).tasks)
  ) {
    return [];
  }
  const tasks = (parsed as { tasks: unknown[] }).tasks;
  const out: ContextStubTask[] = [];
  for (const t of tasks) {
    if (
      t &&
      typeof t === 'object' &&
      typeof (t as { taskId?: unknown }).taskId === 'string' &&
      typeof (t as { title?: unknown }).title === 'string'
    ) {
      const taskId = (t as { taskId: string }).taskId.trim();
      const title = (t as { title: string }).title.trim();
      const snippet =
        typeof (t as { snippet?: unknown }).snippet === 'string'
          ? (t as { snippet: string }).snippet.trim()
          : '';
      if (taskId.length > 0 && title.length > 0) {
        out.push({ taskId, title, snippet });
      }
    }
  }
  return out;
}

function buildRagCannedAnswer(
  tasks: readonly ContextStubTask[],
  promptText: string,
): string {
  const byId = new Map(tasks.map((t) => [t.taskId, t]));
  const apiRefactor = byId.get('task-api-001');
  const openApiSpec = byId.get('task-api-002');
  if (
    apiRefactor &&
    openApiSpec &&
    /\b(block|blocking|blocked|api refactor|openapi|v2)\b/i.test(promptText)
  ) {
    return [
      `${apiRefactor.taskId} (${apiRefactor.title}) is blocked by ${openApiSpec.taskId} (${openApiSpec.title}).`,
      `The OpenAPI spec for the v2 Tasks resource still needs contract decisions before publishing, so it is blocking the v2 endpoint refactor.`,
      `(task ${apiRefactor.taskId}) (task ${openApiSpec.taskId})`,
      `This deterministic stub response is grounded in retrieved task context; no real LLM call was made.`,
    ].join(' ');
  }

  const summary = tasks
    .slice(0, 5)
    .map((t) => `${t.taskId} — ${t.title}`)
    .join(', ');
  return `Retrieved task context includes: ${summary}. This deterministic response is grounded in retrieved tasks; no real LLM call was made.`;
}

/**
 * SHA-256-derived deterministic vector. Concatenates 48 hashes
 * (SHA-256(input) || SHA-256(input || ":1") || ... || SHA-256(input || ":47"))
 * → 1536 bytes → maps each byte to a float in [-1, 1] → L2-normalizes.
 *
 * Same input → identical vector across runs and processes. Used by both
 * `embed` and the bench-script smoke tests to keep tests reproducible.
 */
function deterministicVector(input: string): number[] {
  const bytes = Buffer.alloc(EMBEDDING_DIMENSIONS);
  const blockCount = EMBEDDING_DIMENSIONS / 32;
  for (let i = 0; i < blockCount; i++) {
    const salt = i === 0 ? input : `${input}:${i}`;
    const digest = createHash('sha256').update(salt).digest();
    digest.copy(bytes, i * 32);
  }
  const raw = new Array<number>(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    raw[i] = (bytes[i] / 255) * 2 - 1;
  }
  let normSq = 0;
  for (const x of raw) normSq += x * x;
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < raw.length; i++) raw[i] = raw[i] / norm;
  return raw;
}

function buildCannedFor(schemaName: string, userMessage?: string): unknown {
  switch (schemaName) {
    case 'TaskSuggestion':
      return {
        category: 'Work → General',
        priority: 'medium',
        tags: ['stub'],
        estimatedEffort: 1,
      };
    case 'CategorizationSuggestion':
      // Issue 11 (D) — deterministic suggestion keyed on simple keyword
      // matching of the JSON-stringified title+description we receive on
      // `opts.user`. Anchored on the AC example ("Fix SSL cert" →
      // Engineering / High / [security, infra] / S) so the integration
      // spec can rely on a stable canned shape, but kept varied across a
      // few keyword buckets so the demo flow shows different chip values
      // for different inputs without needing a real LLM.
      return buildCategorizationCanned(userMessage ?? '');
    case 'CreateTaskIntent':
      // Issue 14 — deterministic intent classification keyed on simple
      // create-verb keyword matching of the JSON-stringified message we
      // receive on `opts.user`. The AC's two example messages each land
      // on the expected branch ("Create a task to fix the SSL cert" →
      // create_task / "What tasks do I have?" → query) so the
      // integration spec can rely on a stable canned shape without a
      // real LLM. Keywords are a deliberately loose substring match;
      // the real OpenAI binding does the proper natural-language
      // classification.
      return buildCreateTaskIntentCanned(userMessage ?? '');
    default:
      return {};
  }
}

interface StubCategorizationShape {
  category: string;
  priority: 'Low' | 'Medium' | 'High';
  tags: string[];
  estimatedEffort: 'XS' | 'S' | 'M' | 'L' | 'XL';
}

interface StubCreateTaskIntentDraft {
  title: string;
  description: string | null;
  category: string | null;
  priority: 'low' | 'medium' | 'high' | null;
  tags: string[];
  estimatedEffort: number | null;
}

// Flat wire shape — `draft` is always present (null on the query branch).
// Mirrors the prompt v1.1.0 + flat `CreateTaskIntentSchema` so the stub
// round-trips through `opts.schema.safeParse` cleanly.
type StubCreateTaskIntentShape = {
  intent: 'create_task' | 'query';
  draft: StubCreateTaskIntentDraft | null;
};

const CREATE_VERB_RE =
  /\b(create|add|make|track|capture|set\s+up|new\s+task|remind\s+me\s+to|schedule)\b/i;

/**
 * Pattern-matched canned response for the issue-14 create-task intent
 * classifier. Uses the same broad keyword bands as
 * `buildCategorizationCanned` so a single user message ("Fix the SSL
 * cert" → security band) lands on a deterministic draft shape that
 * exercises the dashboard draft card without the LLM.
 *
 * Pulls the title from the user message by stripping the common
 * "Create a task to …" prefix; everything after the first verb is kept
 * as the title body and capitalized at the start. The draft fields then
 * use the same keyword buckets as smart-categorization, with priority +
 * effort coerced into the lowercase / numeric forms `TaskService.create`
 * accepts (mirroring `CreateTaskDto` so the draft can be passed
 * verbatim into `/chat/confirm-create`).
 */
function buildCreateTaskIntentCanned(
  userMessage: string,
): StubCreateTaskIntentShape {
  // The user-message envelope is JSON-stringified by the prompt builder
  // (`buildCreateTaskIntentUserMessage`) — peel out the literal `message`
  // value before pattern matching so we don't accidentally classify on
  // the framing line itself.
  const message = extractWrappedMessage(userMessage);

  if (!CREATE_VERB_RE.test(message)) {
    // Flat shape: `draft: null` is the wire-level signal for "no draft"
    // on the query branch. The IntentService projection drops the key
    // before the public ChatIntentResponse leaves the server.
    return { intent: 'query', draft: null };
  }

  const title = extractTitleFromCreateMessage(message);
  const lower = message.toLowerCase();

  if (
    /\b(ssl|cert|auth|security|oauth|jwt|cve|vulnerab|exploit|encrypt)\b/.test(
      lower,
    )
  ) {
    return {
      intent: 'create_task',
      draft: {
        title,
        description: null,
        category: 'Engineering',
        priority: 'high',
        tags: ['security', 'infra', 'ssl'],
        estimatedEffort: 2,
      },
    };
  }
  if (/\b(bug|fix|error|crash|regression|fault|broken)\b/.test(lower)) {
    return {
      intent: 'create_task',
      draft: {
        title,
        description: null,
        category: 'Engineering',
        priority: 'medium',
        tags: ['bug', 'triage'],
        estimatedEffort: 2,
      },
    };
  }
  if (/\b(buy|grocery|errand|laundry|household|home|family|kid)\b/.test(lower)) {
    return {
      intent: 'create_task',
      draft: {
        title,
        description: null,
        category: 'Personal',
        priority: 'low',
        tags: ['errand', 'household'],
        estimatedEffort: 1,
      },
    };
  }
  if (
    /\b(onboard|hire|nda|access|provision|tooling|sync|standup|meeting)\b/.test(
      lower,
    )
  ) {
    return {
      intent: 'create_task',
      draft: {
        title,
        description: null,
        category: 'Operations',
        priority: 'medium',
        tags: ['onboarding', 'access'],
        estimatedEffort: 3,
      },
    };
  }
  return {
    intent: 'create_task',
    draft: {
      title,
      description: null,
      category: 'Work',
      priority: 'medium',
      tags: ['general'],
      estimatedEffort: 2,
    },
  };
}

const WRAPPED_MESSAGE_RE = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/;

/**
 * Pull the literal `message` value out of the JSON-stringified envelope
 * the prompt builder produces. Falls back to the raw string when no
 * envelope is present (e.g., a unit test that calls the stub with a
 * bare user message).
 */
function extractWrappedMessage(raw: string): string {
  const match = raw.match(WRAPPED_MESSAGE_RE);
  if (!match) return raw;
  try {
    // Re-parse the JSON-quoted value to undo the JSON.stringify escapes.
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return match[1];
  }
}

const CREATE_PREFIX_RE =
  /^\s*(?:please\s+)?(?:can\s+you\s+)?(?:create|add|make|track|capture|set\s+up|new|remind\s+me|schedule)\s+(?:a\s+|the\s+|me\s+a\s+)?(?:reminder\s+(?:to|about|for)\s+|task\s+(?:to|about|for)\s+|new\s+task\s+(?:to|about|for)\s+|to\s+)?/i;

function extractTitleFromCreateMessage(message: string): string {
  const stripped = message.replace(CREATE_PREFIX_RE, '').trim();
  const body = stripped.length > 0 ? stripped : message.trim();
  const cleaned = body.replace(/[.!?\s]+$/g, '');
  if (cleaned.length === 0) return 'New task';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function buildCategorizationCanned(userMessage: string): StubCategorizationShape {
  const text = userMessage.toLowerCase();
  // Keyword buckets — order matters; first match wins. The AC bucket
  // (security / auth / cert / ssl) is first so the canonical example
  // demo input ("Fix SSL cert") deterministically lands there.
  if (
    /\b(ssl|cert|auth|security|oauth|jwt|cve|vulnerab|exploit|encrypt)\b/.test(
      text,
    )
  ) {
    return {
      category: 'Engineering',
      priority: 'High',
      tags: ['security', 'infra', 'ssl'],
      estimatedEffort: 'S',
    };
  }
  if (/\b(bug|fix|error|crash|regression|fault|broken)\b/.test(text)) {
    return {
      category: 'Engineering',
      priority: 'Medium',
      tags: ['bug', 'triage'],
      estimatedEffort: 'S',
    };
  }
  if (/\b(buy|grocery|errand|laundry|household|home|family|kid)\b/.test(text)) {
    return {
      category: 'Personal',
      priority: 'Low',
      tags: ['errand', 'household'],
      estimatedEffort: 'XS',
    };
  }
  if (
    /\b(onboard|hire|nda|access|provision|tooling|sync|standup|meeting)\b/.test(
      text,
    )
  ) {
    return {
      category: 'Operations',
      priority: 'Medium',
      tags: ['onboarding', 'access'],
      estimatedEffort: 'M',
    };
  }
  return {
    category: 'Work',
    priority: 'Medium',
    tags: ['general'],
    estimatedEffort: 'M',
  };
}

/**
 * Best-effort schema-aware default builder. Walks the Zod 4 schema's
 * internal `.def` discriminator and emits a minimal valid value per
 * supported node. New schema types added in later issues should extend
 * this switch — the fallback throws so silent corruption is impossible.
 */
function synthesizeFromSchema(schema: ZodType<unknown>): unknown {
  type ZodInternal = {
    _zod?: { def?: { type?: string; values?: readonly unknown[] } };
    def?: { type?: string; values?: readonly unknown[] };
    shape?: Record<string, ZodType<unknown>>;
    element?: ZodType<unknown>;
    options?: readonly ZodType<unknown>[];
  };
  const node = schema as unknown as ZodInternal;
  const def = node._zod?.def ?? node.def;
  const type = def?.type;

  switch (type) {
    case 'object': {
      const shape = node.shape ?? {};
      const out: Record<string, unknown> = {};
      for (const [k, child] of Object.entries(shape)) {
        out[k] = synthesizeFromSchema(child);
      }
      return out;
    }
    case 'string':
      return 'stub';
    case 'number':
    case 'int':
      return 1;
    case 'boolean':
      return false;
    case 'enum': {
      const values = def?.values;
      if (Array.isArray(values) && values.length > 0) return values[0];
      return null;
    }
    case 'array':
      return [];
    case 'optional':
    case 'nullable':
      return null;
    case 'literal': {
      const values = def?.values;
      if (Array.isArray(values) && values.length > 0) return values[0];
      return null;
    }
    default:
      throw new Error(
        `StubLlmClient.generateStructured: unsupported schema node "${type}". Extend synthesizeFromSchema in stub-llm-client.ts for the new shape.`,
      );
  }
}
