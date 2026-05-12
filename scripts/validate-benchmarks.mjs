#!/usr/bin/env node
/**
 * scripts/validate-benchmarks.mjs — verifies that docs/benchmarks.md
 * carries every required table after a stub-mode run of
 * scripts/bench-ai.mjs.
 *
 * Pure file inspection — this script never spawns a process and never
 * writes to disk. The orchestrator (scripts/validate-pristine.mjs) is
 * responsible for running bench-ai.mjs (with snapshot/restore so CI
 * doesn't churn the doc) and then invoking this checker.
 *
 * Exit codes:
 *   0  every required section/table is present
 *   1  one or more required sections/tables are missing
 *   2  docs/benchmarks.md does not exist
 */

import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(SCRIPT_DIR);
const DEFAULT_PATH = join(REPO_ROOT, 'docs', 'benchmarks.md');

const arg = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? DEFAULT_PATH;
const target = arg;

const REQUIRED = [
  { label: 'Embedding throughput heading', re: /^#{1,6}\s+Embedding throughput\b/im },
  {
    label: 'Embedding throughput table header',
    re: /\|\s*N \(texts\)\s*\|\s*Wall time \(ms\)\s*\|\s*Tasks\/sec\s*\|/i,
  },
  { label: 'Embedding throughput row N=1', re: /\|\s*1\s*\|/m },
  { label: 'Embedding throughput row N=10', re: /\|\s*10\s*\|/m },
  { label: 'Embedding throughput row N=100', re: /\|\s*100\s*\|/m },
  { label: 'Vector retrieval latency heading', re: /^#{1,6}\s+Vector retrieval latency\b/im },
  { label: 'Vector retrieval p50 row', re: /\|\s*p50\s*\|/i },
  { label: 'Vector retrieval p95 row', re: /\|\s*p95\s*\|/i },
  { label: 'Prompt construction heading', re: /^#{1,6}\s+Prompt construction (time|cost)\b/im },
  { label: 'Microseconds per construction row', re: /Microseconds per construction/i },
  { label: 'Mode label (stub or real)', re: /Mode:\s+(StubLlmClient|Real OpenAI)/i },
  { label: 'Generated timestamp', re: /Generated:\s+\d{4}-\d{2}-\d{2}T/i },
];

function main() {
  if (!existsSync(target)) {
    process.stderr.write(`validate-benchmarks: missing file ${target}\n`);
    process.stderr.write(
      '  hint: run `node scripts/bench-ai.mjs --corpus=100 --queries=50` first, then rerun this checker.\n',
    );
    process.exit(2);
  }
  const stat = statSync(target);
  if (!stat.isFile()) {
    process.stderr.write(`validate-benchmarks: ${target} is not a regular file\n`);
    process.exit(2);
  }

  const md = readFileSync(target, 'utf8');
  const issues = [];
  for (const { label, re } of REQUIRED) {
    if (!re.test(md)) issues.push(label);
  }

  if (issues.length === 0) {
    process.stdout.write(`validate-benchmarks: OK — ${target} carries every required section.\n`);
    process.exit(0);
  }
  process.stderr.write(`validate-benchmarks: ${issues.length} issue(s) in ${target}:\n`);
  for (const i of issues) process.stderr.write(`  - ${i}\n`);
  process.exit(1);
}

main();
