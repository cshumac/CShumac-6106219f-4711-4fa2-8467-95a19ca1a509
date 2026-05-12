/**
 * Responsive smoke — REQ-FS-FE-004. The shell renders cleanly at a
 * mobile viewport and the mobile-only menu trigger appears.
 */
import { devices, expect, test } from '@playwright/test';
import { SEED, loginUI } from './__fixtures__/helpers';

test.use({ viewport: devices['iPhone 12'].viewport });

test('mobile shell exposes the menu trigger and the topbar', async ({ page }) => {
  await loginUI(page, SEED.ownerA);
  await expect(page.getByTestId('shell-topbar')).toBeVisible();
  await expect(page.getByTestId('topbar-mobile-menu')).toBeVisible();
});

test('mobile task detail route renders without horizontal overflow', async ({ page }) => {
  await loginUI(page, SEED.ownerA);
  const firstCard = page.getByTestId('task-card').first();
  await expect(firstCard).toBeVisible({ timeout: 10_000 });
  await firstCard.getByRole('link', { name: 'View details' }).click();
  await expect(page.getByTestId('task-detail-page')).toBeVisible();

  const overflow = await page
    .getByTestId('task-detail-page')
    .evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(overflow).toBe(false);
});
