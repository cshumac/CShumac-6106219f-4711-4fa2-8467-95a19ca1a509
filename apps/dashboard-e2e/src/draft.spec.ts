/**
 * Conversational create-task e2e — F14 (chat-create with confirmation).
 */
import { type Page, expect, test } from '@playwright/test';
import { SEED, loginUI } from './__fixtures__/helpers';

function chatInput(page: Page) {
  return page.locator('[data-testid="chat-panel-input"] input');
}

test.describe('Chat draft (create_task intent)', () => {
  test('Owner can submit a create_task message and see the draft card', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('chat-trigger').click();
    await expect(page.getByTestId('chat-panel')).toBeVisible();

    await chatInput(page).fill('Create a task to fix the SSL cert');
    await chatInput(page).press('Enter');

    const draft = page.getByTestId('chat-draft-card');
    await expect(draft).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('chat-draft-title')).toBeVisible();
    await expect(page.getByTestId('chat-draft-confirm')).toBeVisible();
    await expect(page.getByTestId('chat-draft-cancel')).toBeVisible();
  });

  test('Cancel discards the draft (no card after click)', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('chat-trigger').click();
    await chatInput(page).fill('Create a task to ship the migration');
    await chatInput(page).press('Enter');

    await expect(page.getByTestId('chat-draft-card')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId('chat-draft-cancel').click();
    await expect(page.getByTestId('chat-draft-card')).toHaveCount(0);
  });

  test('Confirm writes the task and the draft card disappears', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('chat-trigger').click();
    const phrase = `Create a task ${Date.now()} to verify chat-create`;
    await chatInput(page).fill(phrase);
    await chatInput(page).press('Enter');

    const draft = page.getByTestId('chat-draft-card');
    await expect(draft).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('chat-draft-confirm').click();
    await expect(draft).toHaveCount(0, { timeout: 10_000 });
  });
});
