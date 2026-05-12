/**
 * Tasks page e2e — F3 (CRUD), F11 (categorization chips on create).
 */
import { expect, test, type Page } from '@playwright/test';
import { SEED, loginUI } from './__fixtures__/helpers';

test.describe('Tasks page', () => {
  async function createTask(page: Parameters<typeof loginUI>[0], title: string) {
    await page.getByTestId('new-task-title').fill(title);
    await page.getByTestId('new-task-submit').click();
    await expect(page.getByTestId('tasks-grid').getByText(title)).toBeVisible({
      timeout: 10_000,
    });
  }

  async function dragTaskToLane(
    page: Page,
    title: string,
    targetStatus: 'todo' | 'in_progress' | 'done',
  ): Promise<void> {
    const source = page
      .locator('[data-testid^="task-drag-card-"]')
      .filter({ hasText: title });
    const target = page.getByTestId(`task-lane-drop-${targetStatus}`);
    await source.scrollIntoViewIfNeeded();
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    if (!sourceBox || !targetBox) return;

    await page.mouse.move(
      sourceBox.x + sourceBox.width / 2,
      sourceBox.y + Math.min(24, sourceBox.height / 2),
    );
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 10, sourceBox.y + 32, {
      steps: 5,
    });
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 24, {
      steps: 25,
    });
    await page.mouse.up();
  }

  test('Owner can create a task and the chip group surfaces suggestions', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    const title = `E2E pristine task ${Date.now()}`;

    await page.getByTestId('new-task-title').fill(title);
    await page
      .getByTestId('new-task-description')
      .fill('Renew the SSL cert that expired on staging — security and infra.');

    // The create form fires /categorize on debounce, then renders chips
    // inside `create-task-chip-group`. Wait for the chip group to
    // populate.
    const chipGroup = page.getByTestId('create-task-chip-group');
    await expect(chipGroup).toBeVisible({ timeout: 10_000 });
    await expect(chipGroup.locator('[data-testid="chip-button"]').first()).toBeVisible(
      { timeout: 10_000 },
    );

    // Submit and verify the task lands in the grid.
    await page.getByTestId('new-task-submit').click();
    const grid = page.getByTestId('tasks-grid');
    await expect(grid.getByText(title)).toBeVisible({ timeout: 10_000 });
  });

  test('the category filter dropdown lists All + categories present in tasks', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    const select = page.getByTestId('filter-category');
    await expect(select).toBeVisible();

    const optionTexts = (await select.locator('option').allTextContents()).map(
      (t) => t.trim(),
    );
    expect(optionTexts.length).toBeGreaterThanOrEqual(1);
    expect(optionTexts[0].toLowerCase()).toContain('all');
    expect(optionTexts.every((text) => text.length > 0)).toBe(true);
  });

  test('Owner can sort, open detail, edit, cancel delete, and confirm delete', async ({ page }) => {
    await loginUI(page, SEED.ownerA);
    const stamp = Date.now();
    const titleA = `A sort e2e ${stamp}`;
    const titleZ = `Z sort e2e ${stamp}`;
    await createTask(page, titleZ);
    await createTask(page, titleA);

    await page.getByTestId('task-sort').selectOption('title_asc');
    const [indexA, indexZ] = await page
      .getByTestId('task-card')
      .evaluateAll((cards, titles) => {
        const [a, z] = titles as string[];
        return [
          cards.findIndex((card) => card.textContent?.includes(a)),
          cards.findIndex((card) => card.textContent?.includes(z)),
        ];
      }, [titleA, titleZ]);
    expect(indexA).toBeGreaterThanOrEqual(0);
    expect(indexZ).toBeGreaterThanOrEqual(0);
    expect(indexA).toBeLessThan(indexZ);

    const card = page.getByTestId('task-card').filter({ hasText: titleZ });
    await card.getByRole('link', { name: 'View details' }).click();
    await expect(page.getByTestId('task-detail-page')).toBeVisible();
    await expect(page.getByTestId('task-detail-title')).toContainText(titleZ);

    const editedTitle = `${titleZ} edited`;
    await page.getByTestId('task-detail-edit').click();
    await page.getByTestId('task-edit-title').fill(editedTitle);
    await page.getByTestId('task-edit-save').click();
    await expect(page.getByTestId('task-detail-title')).toContainText(
      editedTitle,
      { timeout: 10_000 },
    );

    await page.getByTestId('task-detail-delete').click();
    await expect(page.getByTestId('task-delete-modal')).toBeVisible();
    await page.getByTestId('task-delete-cancel').click();
    await expect(page.getByTestId('task-detail-page')).toBeVisible();

    await page.getByTestId('task-detail-delete').click();
    await page.getByTestId('task-delete-confirm').click();
    await page.waitForURL(/\/tasks(\?|#|$)/, { timeout: 10_000 });
    await expect(page.getByText(editedTitle)).toHaveCount(0, { timeout: 10_000 });
  });

  test('Owner can drag a task between Kanban lanes and the status persists after reload', async ({
    page,
  }) => {
    await loginUI(page, SEED.ownerA);
    const title = `Kanban drag e2e ${Date.now()}`;
    await createTask(page, title);

    const todoLane = page.getByTestId('task-lane-todo');
    const progressLane = page.getByTestId('task-lane-in_progress');
    await expect(todoLane.getByText(title)).toBeVisible({ timeout: 10_000 });

    await dragTaskToLane(page, title, 'in_progress');
    await expect(progressLane.getByText(title)).toBeVisible({ timeout: 10_000 });

    await page.reload();
    await expect(page.getByTestId('task-lane-in_progress').getByText(title)).toBeVisible({
      timeout: 10_000,
    });
  });

  test('Viewer sees only own-assigned tasks (no foreign rows)', async ({ page }) => {
    await loginUI(page, SEED.viewerAChild);
    // Either the grid renders only own-assigned tasks, or the empty
    // state shows. We assert no row references org-b in the rendered
    // markup (the viewer should never see a foreign-org row).
    const html = await page.content();
    expect(html).not.toContain('org-b');
    expect(html).not.toContain('owner@b.org');
    await expect(page.getByTestId('new-task-title')).toHaveCount(0);
    await expect(page.getByTestId('task-card').locator('[data-testid^="edit-task-"]')).toHaveCount(
      0,
    );
    await expect(
      page.getByTestId('task-card').locator('[data-testid^="delete-task-"]'),
    ).toHaveCount(0);
  });
});
