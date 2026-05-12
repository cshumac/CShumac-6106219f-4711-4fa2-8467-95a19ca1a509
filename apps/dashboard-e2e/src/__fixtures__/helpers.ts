/**
 * Shared Playwright helpers for the dashboard-e2e suite. Centralizes
 * the seeded credentials and the login dance so each spec stays focused
 * on its own product surface.
 *
 * Default API origin matches the orchestrator's `apps/api` boot: the
 * dashboard reaches the API via the in-app `apiBaseUrl` token (browser
 * → http://localhost:3000). If the orchestrator overrides ports, set
 * `E2E_API_URL` / `E2E_DASHBOARD_URL` and these helpers honor them.
 */

import type { Page } from '@playwright/test';

export const SEED = {
  ownerA: { email: 'owner@a.org', password: 'pw' },
  adminAChild: { email: 'admin@a-child.org', password: 'pw' },
  viewerAChild: { email: 'viewer@a-child.org', password: 'pw' },
} as const;

export const DASHBOARD_URL =
  process.env['E2E_DASHBOARD_URL'] ?? 'http://localhost:4200';

export async function loginUI(
  page: Page,
  cred: { email: string; password: string },
): Promise<void> {
  await page.goto(`${DASHBOARD_URL}/login`);
  await page.getByTestId('login-email').fill(cred.email);
  await page.getByTestId('login-password').fill(cred.password);
  await page.getByTestId('login-submit').click();
  // After a successful login the auth guard redirects to /tasks.
  await page.waitForURL(/\/tasks(\?|#|$)/, { timeout: 10_000 });
  // Topbar mounts only inside the authenticated shell.
  await page.getByTestId('shell-topbar').waitFor({ state: 'visible' });
}
