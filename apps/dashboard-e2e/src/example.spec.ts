/**
 * Pristine-validation smoke for the dashboard. The focused suites live
 * in sibling *.spec.ts files; this one stays a single liveness gate so
 * a "dev server is down" failure surfaces with one readable assertion.
 */
import { expect, test } from '@playwright/test';
import { DASHBOARD_URL } from './__fixtures__/helpers';

test('unauthenticated visit redirects to /login', async ({ page }) => {
  await page.goto(`${DASHBOARD_URL}/tasks`);
  await page.waitForURL(/\/login(\?|#|$)/, { timeout: 10_000 });
  // The login form is the canonical proof the dashboard rendered.
  await expect(page.getByTestId('login-email')).toBeVisible();
  await expect(page.getByTestId('login-password')).toBeVisible();
  await expect(page.getByTestId('login-submit')).toBeVisible();
});
