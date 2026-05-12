/**
 * Auth UX e2e — F5 (login + JWT storage + interceptor + redirects).
 */
import { expect, test } from '@playwright/test';
import { DASHBOARD_URL, SEED, loginUI } from './__fixtures__/helpers';

test.describe('Auth UX', () => {
  test('valid credentials log in and the JWT lands in localStorage (tv_jwt)', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    const tokenInStorage = await page.evaluate(() =>
      window.localStorage.getItem('tv_jwt'),
    );
    expect(typeof tokenInStorage === 'string' && tokenInStorage.length > 20).toBe(
      true,
    );
  });

  test('the role + email render in the topbar after login', async ({ page }) => {
    await loginUI(page, SEED.adminAChild);
    await expect(page.getByTestId('topbar-user-email')).toContainText(
      'admin@a-child.org',
    );
    await expect(page.getByTestId('topbar-role-badge')).toContainText(/admin/i);
  });

  test('invalid credentials surface the inline error and stay on /login', async ({ page }) => {
    await page.goto(`${DASHBOARD_URL}/login`);
    await page.getByTestId('login-email').fill('owner@a.org');
    await page.getByTestId('login-password').fill('definitely-wrong');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toBeVisible({
      timeout: 10_000,
    });
    expect(page.url()).toContain('/login');
  });

  test('logout clears the session and routes back to /login', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('shell-logout').click();
    await page.waitForURL(/\/login(\?|#|$)/, { timeout: 10_000 });
    const tokenAfter = await page.evaluate(() =>
      window.localStorage.getItem('tv_jwt'),
    );
    expect(tokenAfter).toBeFalsy();
  });

  test('the HTTP interceptor attaches Bearer to /tasks calls', async ({ page }) => {
    // The login redirect to /tasks fires the list fetch on shell
    // mount, so the request must be observed BEFORE we trigger login —
    // setting up `waitForRequest` after `loginUI` would race the
    // request that already happened.
    const tasksRequest = page.waitForRequest((req) =>
      /\/tasks(\?|$)/.test(req.url()) &&
      req.method() === 'GET' &&
      !!req.headers()['authorization'],
    );
    await loginUI(page, SEED.ownerA);
    const req = await tasksRequest;
    expect(req.headers()['authorization']).toMatch(/^Bearer\s+\S+/);
  });
});
