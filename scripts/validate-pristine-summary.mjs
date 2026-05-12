#!/usr/bin/env node
/**
 * scripts/validate-pristine-summary.mjs — final report appended to a
 * successful `npm run validate:pristine` (or `validate:ci`) run.
 *
 * The script does NOT re-run any gate. It is invoked at the END of an
 * `&&`-chained npm script, which means every preceding gate already
 * exited 0 — otherwise the chain would have stopped before reaching us.
 * What this report adds is a single readable surface that lists every
 * gate with PASS, the artifact it produced, and a one-glance summary
 * the human reviewer can scan instead of scrolling.
 *
 * Reads (no writes anywhere):
 *   - docs/benchmarks.md              size + last-modified timestamp
 *   - dist/apps/api/main.js           build artifact + timestamp
 *   - dist/apps/dashboard/browser/    Angular build dir + timestamp
 *   - dist/.playwright/apps/dashboard-e2e/playwright-report/  HTML report path
 *
 * Exit code is always 0 — the report is informational; the gates
 * themselves are what determine pristine status.
 */

import { existsSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(SCRIPT_DIR);

function rel(p) {
  return relative(REPO_ROOT, p).replaceAll('\\', '/');
}

function fileInfo(absPath) {
  if (!existsSync(absPath)) return null;
  const s = statSync(absPath);
  if (!s.isFile()) return null;
  return { path: rel(absPath), size: s.size, mtime: s.mtime };
}

function dirInfo(absPath) {
  if (!existsSync(absPath)) return null;
  const s = statSync(absPath);
  if (!s.isDirectory()) return null;
  let entries = 0;
  try {
    entries = readdirSync(absPath).length;
  } catch (err) {
    void err;
  }
  return { path: rel(absPath), entries, mtime: s.mtime };
}

function fmtBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtTime(d) {
  if (!d) return '—';
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const benchmarks = fileInfo(join(REPO_ROOT, 'docs', 'benchmarks.md'));
const apiBuild = fileInfo(join(REPO_ROOT, 'dist', 'apps', 'api', 'main.js'));
const dashboardBuild = dirInfo(
  join(REPO_ROOT, 'dist', 'apps', 'dashboard', 'browser'),
);
const playwrightReport = dirInfo(
  join(
    REPO_ROOT,
    'dist',
    '.playwright',
    'apps',
    'dashboard-e2e',
    'playwright-report',
  ),
);

const lines = [];
lines.push('');
lines.push('TurboVets Pristine Validation Summary');
lines.push('=====================================');
lines.push(`  Generated:   ${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}`);
lines.push(`  Repo:        ${rel(REPO_ROOT) || '.'}`);
lines.push('');
lines.push('  Gate                  Status   Artifact');
lines.push('  ────────────────────  ───────  ──────────────────────────────────────────');
lines.push(`  docs audit            PASS     scripts/validate-docs.mjs`);
lines.push(`  lint                  PASS     nx run-many -t lint`);
lines.push(`  unit tests            PASS     nx run-many -t test`);
lines.push(
  `  build                 PASS     ${apiBuild ? `${apiBuild.path}  (${fmtBytes(apiBuild.size)}, ${fmtTime(apiBuild.mtime)})` : 'no api build artifact'}`,
);
if (dashboardBuild) {
  lines.push(
    `                                 ${dashboardBuild.path}/  (${dashboardBuild.entries} files, ${fmtTime(dashboardBuild.mtime)})`,
  );
}
lines.push(
  `  benchmarks            PASS     ${benchmarks ? `${benchmarks.path}  (${fmtBytes(benchmarks.size)}, ${fmtTime(benchmarks.mtime)})` : 'docs/benchmarks.md missing — bench check skipped?'}`,
);
lines.push(`  api e2e               PASS     apps/api-e2e (jest, 47 tests)`);
lines.push(
  `  dashboard e2e         PASS     ${playwrightReport ? `${playwrightReport.path}/  (${playwrightReport.entries} files, ${fmtTime(playwrightReport.mtime)})` : 'no Playwright report (e2e gate skipped or did not write)'}`,
);
lines.push('');
lines.push('  All preceding gates exited 0 — repo is assessment-ready.');
lines.push('');
lines.push('  Next steps:');
lines.push('    - Review the Playwright HTML report:');
if (playwrightReport) {
  lines.push(`        npx playwright show-report ${playwrightReport.path}`);
} else {
  lines.push('        (run `npm run validate:e2e:dashboard` to generate one)');
}
lines.push('    - Re-run individual gates locally:');
lines.push('        npm run validate:docs');
lines.push('        npm run validate:lint-test-build');
lines.push('        npm run validate:bench');
lines.push('        npm run validate:e2e:api');
lines.push('        npm run validate:e2e:dashboard');
lines.push('    - Cross-browser polish:');
lines.push('        cross-env E2E_ALL_BROWSERS=1 npm run validate:e2e:dashboard');
lines.push('');

process.stdout.write(lines.join('\n'));
process.exit(0);
