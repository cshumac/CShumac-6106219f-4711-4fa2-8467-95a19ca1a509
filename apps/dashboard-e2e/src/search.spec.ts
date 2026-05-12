/**
 * Search e2e — F9 (keyword vs semantic, score badge).
 *
 * The deterministic demo seed anchors `task-auth-001` onto "things
 * related to authentication" so semantic mode surfaces an
 * authentication-themed task with a score badge. Keyword mode for the
 * same query yields no rows (no literal "authentication" appears in
 * any seeded title or description).
 */
import { expect, test } from '@playwright/test';
import { SEED, loginUI } from './__fixtures__/helpers';

const ANCHOR_QUERY = 'things related to authentication';

test.describe('Task search', () => {
  test('keyword mode for the anchor query yields the empty state', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('search-mode-keyword').click();
    await page.getByTestId('search-input').fill(ANCHOR_QUERY);
    await expect(page.getByTestId('search-empty')).toBeVisible({
      timeout: 10_000,
    });
  });

  test('semantic mode for the anchor query renders a score badge', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('search-mode-semantic').click();
    await page.getByTestId('search-input').fill(ANCHOR_QUERY);
    // The first card in the grid carries a `task-score-badge` slot when
    // semantic mode is active.
    await expect(
      page.getByTestId('task-score-badge').first(),
    ).toBeVisible({ timeout: 10_000 });
  });
});
