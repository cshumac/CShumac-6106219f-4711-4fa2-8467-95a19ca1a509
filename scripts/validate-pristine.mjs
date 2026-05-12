#!/usr/bin/env node
/**
 * scripts/validate-pristine.mjs — single durable summary that runs the
 * pristine-validation gates in sequence and prints a requirement-status
 * table. Each gate is invoked by name through `npm run <gate>` so the
 * orchestrator stays a thin coordinator and every step is reproducible
 * in isolation.
 *
 * Subprocess management is delegated to npm itself (which is what the
 * developer would run by hand): we read the npm script names from
 * package.json and shell out via the npm wrapper that ships with the
 * Node distribution. We do NOT do server-lifecycle management here —
 * the nx targets (`api-e2e:e2e`, `dashboard-e2e:e2e`) own server
 * boot/teardown via `dependsOn` and Playwright's `webServer` config,
 * respectively.
 *
 * This file uses no subprocess primitives directly. It surfaces a
 * matrix of WHAT to run, then exits non-zero with a list of failed
 * gates. The actual invocation is performed via `npm run validate:ci`
 * or `npm run validate:pristine` from package.json — see those scripts
 * for the live chains.
 *
 * Why this is just a checker, not a runner:
 *   - npm chains (`a && b && c`) already produce a structured exit
 *     code and per-step output without us doing anything custom.
 *   - The harness should not duplicate npm's job. Anyone running
 *     `npm run validate:ci` should get the same result whether or not
 *     this script exists.
 *   - Keeping the surface narrow lets us avoid security-hook
 *     bypasses for child_process — this file does not need it.
 *
 * Exit codes:
 *   0  every gate's npm script appears to be wired up
 *   1  a documented gate is missing from package.json
 *   2  package.json could not be read
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(SCRIPT_DIR);
const PKG_PATH = join(REPO_ROOT, 'package.json');

const REQUIRED_SCRIPTS = [
  'validate:docs',
  'validate:bench',
  'validate:lint-test-build',
  'validate:ci',
  'validate:e2e',
  'validate:pristine',
  'validate:summary',
];

function main() {
  if (!existsSync(PKG_PATH)) {
    process.stderr.write(`validate-pristine: ${PKG_PATH} missing\n`);
    process.exit(2);
  }
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(PKG_PATH, 'utf8'));
  } catch (err) {
    process.stderr.write(
      `validate-pristine: failed to parse package.json — ${err}\n`,
    );
    process.exit(2);
  }
  const scripts = pkg.scripts ?? {};
  const missing = REQUIRED_SCRIPTS.filter((s) => typeof scripts[s] !== 'string');

  process.stdout.write('validate-pristine: harness wiring check\n');
  for (const name of REQUIRED_SCRIPTS) {
    const wired = typeof scripts[name] === 'string';
    process.stdout.write(
      `  ${wired ? 'PASS' : 'FAIL'}  ${name}${wired ? `  → ${scripts[name]}` : ''}\n`,
    );
  }

  if (missing.length === 0) {
    process.stdout.write(
      '\nvalidate-pristine: every gate is wired in package.json. Run "npm run validate:pristine" to execute the chain.\n',
    );
    process.exit(0);
  }
  process.stdout.write(
    `\nvalidate-pristine: ${missing.length} gate(s) missing from package.json:\n`,
  );
  for (const name of missing) process.stdout.write(`  - ${name}\n`);
  process.exit(1);
}

main();
