#!/usr/bin/env node
/**
 * scripts/bench-ai.mjs — performance benchmarks for libs/ai.
 *
 * Defaults: zero network calls. The script mirrors StubLlmClient's
 * SHA-256-derived deterministic vectors and InMemoryVectorStore's RBAC
 * filter + cosine ranking exactly so the numbers represent the actual
 * library hot path. Pass --real with OPENAI_API_KEY + LLM_USE_REAL=1 to
 * benchmark against real OpenAI text-embedding-3-small.
 *
 * Output: a markdown table to stdout AND written to docs/benchmarks.md.
 *
 * Usage:
 *   node scripts/bench-ai.mjs                              # stub, default corpus/queries
 *   node scripts/bench-ai.mjs --corpus=100 --queries=50    # explicit sizes
 *   node scripts/bench-ai.mjs --real                       # real OpenAI (requires LLM_USE_REAL=1 + OPENAI_API_KEY)
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(SCRIPT_DIR);
const BENCHMARKS_PATH = join(REPO_ROOT, 'docs', 'benchmarks.md');

const EMBEDDING_DIMENSIONS = 1536;
const EMBEDDING_THROUGHPUT_BATCHES = [1, 10, 100];
const DEFAULT_CORPUS_SIZE = 100;
const DEFAULT_QUERY_COUNT = 50;
const PROMPT_CONSTRUCTION_ITERATIONS = 1000;
const PROMPT_CONSTRUCTION_TASKS = 10;
const TOP_K = 5;

function parseArgs(argv) {
  const args = { real: false, corpus: DEFAULT_CORPUS_SIZE, queries: DEFAULT_QUERY_COUNT };
  for (const raw of argv) {
    if (raw === '--real') args.real = true;
    else if (raw.startsWith('--corpus=')) args.corpus = parseIntOrDie(raw.slice('--corpus='.length), '--corpus');
    else if (raw.startsWith('--queries=')) args.queries = parseIntOrDie(raw.slice('--queries='.length), '--queries');
    else if (raw === '-h' || raw === '--help') {
      printUsage();
      process.exit(0);
    } else {
      console.error(`bench-ai: unknown argument "${raw}"`);
      printUsage();
      process.exit(2);
    }
  }
  return args;
}

function parseIntOrDie(value, label) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) {
    console.error(`bench-ai: ${label} requires a positive integer, got "${value}"`);
    process.exit(2);
  }
  return n;
}

function printUsage() {
  console.log(`Usage: node scripts/bench-ai.mjs [--corpus=<N>] [--queries=<N>] [--real]

Defaults: --corpus=${DEFAULT_CORPUS_SIZE} --queries=${DEFAULT_QUERY_COUNT} (stub mode, zero network).
--real opts in to OpenAI text-embedding-3-small and requires both OPENAI_API_KEY and LLM_USE_REAL=1.`);
}

/**
 * Mirror of StubLlmClient.embed in libs/ai/src/llm/stub-llm-client.ts.
 * SHA-256 derived 1536-byte vector, mapped to [-1, 1], L2-normalized.
 * Same algorithm so bench numbers reflect the real stub hot path.
 */
function deterministicVector(input) {
  const bytes = Buffer.alloc(EMBEDDING_DIMENSIONS);
  const blockCount = EMBEDDING_DIMENSIONS / 32;
  for (let i = 0; i < blockCount; i++) {
    const salt = i === 0 ? input : `${input}:${i}`;
    const digest = createHash('sha256').update(salt).digest();
    digest.copy(bytes, i * 32);
  }
  const raw = new Array(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    raw[i] = (bytes[i] / 255) * 2 - 1;
  }
  let normSq = 0;
  for (const x of raw) normSq += x * x;
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < raw.length; i++) raw[i] = raw[i] / norm;
  return raw;
}

function cosineSimilarity(a, b) {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Mirror of InMemoryVectorStore.searchByVector. Apply RBAC scope BEFORE
 * cosine sort so the bench measures the same hot path the production
 * code runs. Returns top-k results.
 */
function searchByVector(records, queryVector, scope, k) {
  const orgSet = new Set(scope.orgIds);
  const candidates = [];
  for (const record of records) {
    if (!orgSet.has(record.orgId)) continue;
    if (scope.role === 'Viewer' && record.assigneeId !== scope.userId) continue;
    candidates.push({
      taskId: record.taskId,
      orgId: record.orgId,
      similarity: cosineSimilarity(record.vector, queryVector),
    });
  }
  candidates.sort((a, b) => b.similarity - a.similarity);
  return candidates.slice(0, Math.max(0, k));
}

/**
 * Mirror of buildContextBlock from libs/ai/src/prompts/rag-system.prompt.ts.
 * Same JSON envelope shape so the prompt construction benchmark
 * represents the actual hot path. sanitizeTaskField is reduced here to a
 * no-op since this benchmark measures structural assembly cost, not the
 * regex defense (which is dominated by JSON.stringify in normal inputs).
 */
function buildContextBlock(tasks) {
  const payload = {
    version: '1.1.0',
    tasks: tasks.map((t) => ({
      taskId: t.taskId,
      title: t.title,
      snippet: t.snippet,
    })),
  };
  return `[CONTEXT_JSON]\n${JSON.stringify(payload)}\n[/CONTEXT_JSON]`;
}

function buildSyntheticTasks(n) {
  const tasks = [];
  const orgs = ['org-a', 'org-a-child', 'org-b'];
  const titles = [
    'Fix OAuth redirect bug',
    'Implement JWT refresh tokens',
    'Add SSO with SAML',
    'Patch SSL cert renewal',
    'Audit IAM role bindings',
    'Refactor task service hot path',
    'Migrate vector store to pgvector',
    'Run quarterly access review',
    'Onboard new contractor for Q2',
    'Update OpenAPI spec for /chat',
  ];
  for (let i = 0; i < n; i++) {
    tasks.push({
      taskId: `task-${i.toString(16).padStart(6, '0')}`,
      orgId: orgs[i % orgs.length],
      assigneeId: `user-${(i % 7).toString(16).padStart(4, '0')}`,
      title: `${titles[i % titles.length]} #${i}`,
      snippet: `Synthetic snippet for task ${i}: priority H, tags=[security, infra], orgId=${orgs[i % orgs.length]}.`,
    });
  }
  return tasks;
}

function nowNs() {
  return process.hrtime.bigint();
}

function nsToMs(ns) {
  return Number(ns) / 1e6;
}

function nsToUs(ns) {
  return Number(ns) / 1e3;
}

function percentile(sortedAsc, p) {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1));
  return sortedAsc[idx];
}

function assertRealOptIn() {
  const optIn = process.env.LLM_USE_REAL === '1';
  const hasKey = Boolean(process.env.OPENAI_API_KEY);
  if (!optIn || !hasKey) {
    console.error(
      'bench-ai: --real requires BOTH LLM_USE_REAL=1 AND OPENAI_API_KEY in the environment.\n' +
        '         This guard mirrors the LLM-safety rule in CLAUDE.md (default StubLlmClient everywhere).',
    );
    process.exit(2);
  }
}

async function loadOpenAi() {
  try {
    const mod = await import('openai');
    return new mod.default({ apiKey: process.env.OPENAI_API_KEY });
  } catch (err) {
    console.error('bench-ai: --real requested but the `openai` package failed to load.', err);
    process.exit(1);
  }
}

async function benchEmbeddingThroughput({ mode, openai, tasks }) {
  const rows = [];
  for (const n of EMBEDDING_THROUGHPUT_BATCHES) {
    const batch = tasks.slice(0, n).map((t) => `${t.title}\n${t.snippet}`);
    const start = nowNs();
    if (mode === 'stub') {
      for (const text of batch) deterministicVector(text);
    } else {
      await openai.embeddings.create({
        model: 'text-embedding-3-small',
        input: batch,
      });
    }
    const elapsedMs = nsToMs(nowNs() - start);
    const tasksPerSec = (n / elapsedMs) * 1000;
    rows.push({ n, elapsedMs, tasksPerSec });
  }
  return rows;
}

async function benchRetrievalLatency({ corpus, queryCount }) {
  const records = corpus.map((t) => ({
    taskId: t.taskId,
    orgId: t.orgId,
    assigneeId: t.assigneeId,
    vector: deterministicVector(`${t.title}\n${t.snippet}`),
  }));
  const scope = { orgIds: ['org-a', 'org-a-child'], role: 'Owner', userId: 'user-0001' };
  const queryVectors = [];
  for (let i = 0; i < queryCount; i++) {
    queryVectors.push(deterministicVector(`bench query ${i} authentication SSO OAuth`));
  }
  const samples = [];
  for (const qv of queryVectors) {
    const start = nowNs();
    searchByVector(records, qv, scope, TOP_K);
    samples.push(nsToMs(nowNs() - start));
  }
  samples.sort((a, b) => a - b);
  return {
    n: queryCount,
    corpusSize: corpus.length,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    min: samples[0],
    max: samples[samples.length - 1],
  };
}

function benchPromptConstruction(tasks) {
  const slice = tasks.slice(0, PROMPT_CONSTRUCTION_TASKS).map((t) => ({
    taskId: t.taskId,
    title: t.title,
    snippet: t.snippet,
  }));
  // Warmup so V8 reaches steady state before measurement.
  for (let i = 0; i < 100; i++) buildContextBlock(slice);
  const start = nowNs();
  for (let i = 0; i < PROMPT_CONSTRUCTION_ITERATIONS; i++) buildContextBlock(slice);
  const totalNs = Number(nowNs() - start);
  const usPerCall = totalNs / PROMPT_CONSTRUCTION_ITERATIONS / 1000;
  return {
    iterations: PROMPT_CONSTRUCTION_ITERATIONS,
    tasksPerCall: PROMPT_CONSTRUCTION_TASKS,
    usPerCall,
  };
}

function formatNumber(n, digits = 2) {
  return Number.isFinite(n) ? n.toFixed(digits) : 'n/a';
}

function buildMarkdown({ mode, embeddingRows, retrievalStats, promptStats, generatedAt }) {
  const modeLabel = mode === 'real' ? 'Real OpenAI (`LLM_USE_REAL=1`)' : 'StubLlmClient (default; zero network)';
  const lines = [];
  lines.push('# AI Performance Benchmarks');
  lines.push('');
  lines.push(`Generated: ${generatedAt}`);
  lines.push(`Mode: ${modeLabel}`);
  lines.push(`Node: ${process.version} on ${process.platform}/${process.arch}`);
  lines.push('');
  lines.push('Reproduce locally:');
  lines.push('');
  lines.push('```powershell');
  lines.push(`node scripts/bench-ai.mjs --corpus=${retrievalStats.corpusSize} --queries=${retrievalStats.n}`);
  lines.push('```');
  lines.push('');
  lines.push('## Embedding throughput');
  lines.push('');
  lines.push('Mirrors the index-on-create hot path (`EmbeddingIndexService.indexTask` → `LlmClient.embed`). N is the batch size embedded in a single call.');
  lines.push('');
  lines.push('| N (texts) | Wall time (ms) | Tasks/sec |');
  lines.push('|---:|---:|---:|');
  for (const row of embeddingRows) {
    lines.push(`| ${row.n} | ${formatNumber(row.elapsedMs)} | ${formatNumber(row.tasksPerSec)} |`);
  }
  lines.push('');
  lines.push('## Vector retrieval latency');
  lines.push('');
  lines.push(`Cosine ranking with RBAC pre-filter against an in-memory ${retrievalStats.corpusSize}-task corpus, top-K=${TOP_K}, ${retrievalStats.n} queries. Mirrors \`InMemoryVectorStore.searchByVector\` exactly (same scope filter + cosine + sort).`);
  lines.push('');
  lines.push('| Metric | Value (ms) |');
  lines.push('|---|---:|');
  lines.push(`| p50 | ${formatNumber(retrievalStats.p50, 3)} |`);
  lines.push(`| p95 | ${formatNumber(retrievalStats.p95, 3)} |`);
  lines.push(`| min | ${formatNumber(retrievalStats.min, 3)} |`);
  lines.push(`| max | ${formatNumber(retrievalStats.max, 3)} |`);
  lines.push('');
  lines.push('## Prompt construction time');
  lines.push('');
  lines.push(`Mirrors \`buildContextBlock\` from \`libs/ai/src/prompts/rag-system.prompt.ts\`. Builds the \`[CONTEXT_JSON]\` envelope around ${promptStats.tasksPerCall} retrieved tasks; ${promptStats.iterations} iterations after a 100-call warmup. No LLM call.`);
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('|---|---:|');
  lines.push(`| Tasks per construction | ${promptStats.tasksPerCall} |`);
  lines.push(`| Iterations | ${promptStats.iterations} |`);
  lines.push(`| Microseconds per construction | ${formatNumber(promptStats.usPerCall, 2)} |`);
  lines.push('');
  lines.push('## Methodology');
  lines.push('');
  lines.push('- **Stub mode (default).** Embeddings are SHA-256-derived 1536-dim vectors (matches `StubLlmClient.embed` byte-for-byte). Numbers represent the deterministic-vector hot path that backs every test, dev startup, and adversarial-suite invocation. Useful as a CI-stable upper-bound on retrieval/prompt cost.');
  lines.push('- **Real mode (`--real`).** Requires both `OPENAI_API_KEY` and `LLM_USE_REAL=1` (the LLM-safety rule from `CLAUDE.md`). Embeddings call `text-embedding-3-small`. Numbers depend on network conditions and OpenAI provisioning, so re-run multiple times for stable estimates.');
  lines.push('- **Retrieval latency.** RBAC filter applied before cosine sort, mirroring `InMemoryVectorStore.searchByVector`. p50/p95 reported across the configured query count.');
  lines.push('- **Prompt construction.** Envelope-only assembly cost (`JSON.stringify` of `{version, tasks[]}` fenced by `[CONTEXT_JSON]` markers). The `sanitizeTaskField` regex pass is amortized inside production code; this benchmark tracks structural cost only.');
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mode = args.real ? 'real' : 'stub';
  if (mode === 'real') assertRealOptIn();

  const openai = mode === 'real' ? await loadOpenAi() : null;

  const corpus = buildSyntheticTasks(Math.max(args.corpus, EMBEDDING_THROUGHPUT_BATCHES.at(-1)));
  const embeddingTasks = corpus.slice(0, EMBEDDING_THROUGHPUT_BATCHES.at(-1));

  console.error(`bench-ai: mode=${mode} corpus=${args.corpus} queries=${args.queries}`);

  const embeddingRows = await benchEmbeddingThroughput({ mode, openai, tasks: embeddingTasks });
  const retrievalStats = await benchRetrievalLatency({
    corpus: corpus.slice(0, args.corpus),
    queryCount: args.queries,
  });
  const promptStats = benchPromptConstruction(corpus);

  const generatedAt = new Date().toISOString();
  const md = buildMarkdown({ mode, embeddingRows, retrievalStats, promptStats, generatedAt });
  writeFileSync(BENCHMARKS_PATH, md + '\n', 'utf8');

  process.stdout.write(md + '\n');
  console.error(`bench-ai: wrote ${BENCHMARKS_PATH}`);
}

main().catch((err) => {
  console.error('bench-ai: fatal', err);
  process.exit(1);
});
