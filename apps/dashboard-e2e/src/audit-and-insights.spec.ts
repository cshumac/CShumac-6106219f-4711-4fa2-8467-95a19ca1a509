/**
 * Audit + Insights cards e2e — F4 (audit visibility per role) and F13
 * (standup report rendering).
 */
import { expect, test } from '@playwright/test';
import { SEED, DASHBOARD_URL, loginUI } from './__fixtures__/helpers';

test.describe('Audit log card', () => {
  test('Owner sees the audit card on /audit', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.goto(`${DASHBOARD_URL}/audit`);
    await expect(page.getByTestId('audit-card')).toBeVisible();
    // Owner has visibility — so the no-visibility banner must NOT be
    // rendered.
    await expect(page.getByTestId('audit-no-visibility')).toHaveCount(0);
  });

  test('Viewer is told they cannot view the audit log', async ({ page }) => {
    await loginUI(page, SEED.viewerAChild);
    await page.goto(`${DASHBOARD_URL}/audit`);
    await expect(page.getByTestId('audit-card')).toBeVisible();
    await expect(page.getByTestId('audit-no-visibility')).toBeVisible();
  });
});

test.describe('Insights card (standup report)', () => {
  test('clicking Generate renders sections from the markdown response', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.goto(`${DASHBOARD_URL}/insights`);
    await expect(page.getByTestId('insights-card')).toBeVisible();

    await page.getByTestId('insights-generate-report').click();

    // Either the loading indicator surfaces and is replaced by the
    // markdown slot, or the slot fills directly. Either way we must
    // end up with at least one section heading.
    await expect(
      page.getByTestId('insights-section-heading').first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('insights-error')).toHaveCount(0);
  });
});
