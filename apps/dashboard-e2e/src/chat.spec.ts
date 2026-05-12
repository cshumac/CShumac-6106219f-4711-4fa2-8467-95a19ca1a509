/**
 * Chat panel e2e — F7/F8 (RAG chat + streaming + source cards).
 *
 * Note on selectors: `chat-panel-input` is the footer wrapper; the
 * actual `<input>` is a descendant. We always go through
 * `chatInput(page)` so a future template tweak only needs one update.
 */
import { type Page, expect, test } from '@playwright/test';
import { SEED, loginUI } from './__fixtures__/helpers';

function chatInput(page: Page) {
  return page.locator('[data-testid="chat-panel-input"] input');
}

test.describe('Chat panel', () => {
  test('Viewer can open the chat panel, send a question, and see source cards', async ({ page }) => {
    await loginUI(page, SEED.viewerAChild);

    await page.getByTestId('chat-trigger').click();
    const panel = page.getByTestId('chat-panel');
    await expect(panel).toBeVisible({ timeout: 5_000 });

    const input = chatInput(page);
    await input.fill('What tasks are assigned to me?');
    await input.press('Enter');

    // Wait for at least one assistant bubble. Source cards may or may
    // not render depending on whether the seed gives the Viewer
    // anything to retrieve — but the assistant message itself MUST
    // render.
    await expect(
      page.getByTestId('chat-message-bubble').first(),
    ).toBeVisible({ timeout: 15_000 });

    // After end-of-stream the sources slot fills if the agent cited
    // any task. We don't fail if it stays empty (Viewer may have no
    // assigned tasks to cite); we just assert we never see a stream
    // error or the session-expired banner.
    await expect(page.getByTestId('chat-stream-error')).toHaveCount(0);
    await expect(page.getByTestId('chat-session-expired')).toHaveCount(0);
  });

  test('clicking a source card navigates to /tasks/:id', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('chat-trigger').click();
    const panel = page.getByTestId('chat-panel');
    await expect(panel).toBeVisible();

    await chatInput(page).fill('Show me my open tasks.');
    await chatInput(page).press('Enter');

    // Wait for the assistant bubble — the assistant always responds.
    await expect(
      page.getByTestId('chat-message-bubble').first(),
    ).toBeVisible({ timeout: 15_000 });

    // Wait for the first source card to render. The Owner with the
    // deterministic demo corpus has ample seeded tasks for the model
    // to cite, so we assert the source card is present rather than
    // branching on its absence.
    const sourceCard = page.getByTestId('source-card').first();
    await expect(sourceCard).toBeVisible({ timeout: 15_000 });
    await sourceCard.click();
    await page.waitForURL(/\/tasks\/[^/]+(\?|#|$)/, { timeout: 5_000 });
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 10_000,
    });
  });
});
