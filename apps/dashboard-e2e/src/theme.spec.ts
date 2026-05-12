/**
 * Theme UX e2e — app-wide dark-mode toggle.
 */
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { DASHBOARD_URL, SEED, loginUI } from './__fixtures__/helpers';

async function htmlHasDarkClass(page: Page): Promise<boolean> {
  return page.locator('html').evaluate((el) => el.classList.contains('dark'));
}

async function contrastRatio(locator: Locator): Promise<number> {
  return locator.first().evaluate((element) => {
    type Rgba = { r: number; g: number; b: number; a: number };

    function parseColor(value: string): Rgba {
      const color = value.trim();
      if (color === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

      const match = color.match(/^rgba?\((.*)\)$/);
      if (!match) throw new Error(`Unsupported color format: ${color}`);

      const parts = match[1]
        .replace('/', ' ')
        .split(/[,\s]+/)
        .filter(Boolean);

      return {
        r: Number(parts[0]),
        g: Number(parts[1]),
        b: Number(parts[2]),
        a: parts[3] === undefined ? 1 : Number(parts[3]),
      };
    }

    function composite(top: Rgba, bottom: Rgba): Rgba {
      const alpha = top.a + bottom.a * (1 - top.a);
      if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };

      return {
        r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
        g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
        b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
        a: alpha,
      };
    }

    function luminance({ r, g, b }: Rgba): number {
      const channels = [r, g, b].map((channel) => {
        const value = channel / 255;
        return value <= 0.03928
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    }

    const foreground = parseColor(getComputedStyle(element).color);
    const backgrounds: Rgba[] = [];
    let node: Element | null = element;
    while (node) {
      backgrounds.push(parseColor(getComputedStyle(node).backgroundColor));
      node = node.parentElement;
    }

    let background = { r: 255, g: 255, b: 255, a: 1 };
    for (const layer of backgrounds.reverse()) {
      if (layer.a > 0) background = composite(layer, background);
    }

    const visibleTextColor = composite(foreground, background);
    const textLuminance = luminance(visibleTextColor);
    const backgroundLuminance = luminance(background);
    const lighter = Math.max(textLuminance, backgroundLuminance);
    const darker = Math.min(textLuminance, backgroundLuminance);
    return (lighter + 0.05) / (darker + 0.05);
  });
}

async function expectReadableText(
  samples: Array<{ name: string; locator: Locator }>,
  minimum = 4.5,
): Promise<void> {
  for (const sample of samples) {
    const ratio = await contrastRatio(sample.locator);
    expect(ratio, `${sample.name} contrast ratio`).toBeGreaterThanOrEqual(
      minimum,
    );
  }
}

test.describe('Theme UX', () => {
  test.use({ colorScheme: 'dark' });

  test('login page follows system dark preference when no override is stored', async ({
    page,
  }) => {
    await page.goto(`${DASHBOARD_URL}/login`);

    await expect(page.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await htmlHasDarkClass(page)).toBe(true);
  });

  test('login toggle persists through reload and authenticated navigation', async ({
    page,
  }) => {
    await page.goto(`${DASHBOARD_URL}/login`);
    await page.getByTestId('theme-toggle').click();

    await expect(page.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect
      .poll(async () =>
        page.evaluate(() => window.localStorage.getItem('tv_theme')),
      )
      .toBe('light');
    expect(await htmlHasDarkClass(page)).toBe(false);

    await page.reload();
    await expect(page.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(await htmlHasDarkClass(page)).toBe(false);

    await loginUI(page, SEED.ownerA);
    await expect(page.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(await htmlHasDarkClass(page)).toBe(false);
  });

  test('topbar toggle updates authenticated dashboard surfaces', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('tv_theme', 'light');
    });
    await loginUI(page, SEED.ownerA);
    await page.getByTestId('theme-toggle').click();

    await expect(page.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await htmlHasDarkClass(page)).toBe(true);

    await expect(page.getByTestId('shell-container')).toBeVisible();
    await expect(page.getByTestId('task-card').first()).toBeVisible();
    await page.getByTestId('chat-trigger').click();
    await expect(page.getByTestId('chat-panel')).toBeVisible();

    await page.goto(`${DASHBOARD_URL}/insights`);
    await expect(page.getByTestId('insights-card')).toBeVisible();
    await page.goto(`${DASHBOARD_URL}/audit`);
    await expect(page.getByTestId('audit-card')).toBeVisible();
  });

  test('task detail and task modals keep readable text in dark mode', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('tv_theme', 'dark');
    });
    await loginUI(page, SEED.ownerA);

    const title = `Dark readable task ${Date.now()}`;
    await page.getByTestId('new-task-title').fill(title);
    await page
      .getByTestId('new-task-description')
      .fill('Dark-mode detail copy should stay readable on task surfaces.');
    await page.getByTestId('new-task-submit').click();

    const card = page.getByTestId('task-card').filter({ hasText: title });
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.getByRole('link', { name: 'View details' }).click();
    await expect(page.getByTestId('task-detail-title')).toContainText(title);

    await expectReadableText([
      { name: 'detail title', locator: page.getByTestId('task-detail-title') },
      {
        name: 'detail description',
        locator: page.getByTestId('task-detail-description'),
      },
      {
        name: 'detail assignee',
        locator: page.getByTestId('task-detail-assignee'),
      },
      {
        name: 'detail organization',
        locator: page.getByTestId('task-detail-org'),
      },
      {
        name: 'detail created by',
        locator: page.getByTestId('task-detail-created-by'),
      },
      {
        name: 'detail effort',
        locator: page.getByTestId('task-detail-effort'),
      },
      {
        name: 'detail created',
        locator: page.getByTestId('task-detail-created'),
      },
      {
        name: 'detail updated',
        locator: page.getByTestId('task-detail-updated'),
      },
      {
        name: 'detail status chip',
        locator: page.getByTestId('task-detail-status'),
      },
      {
        name: 'detail category chip',
        locator: page.getByTestId('task-detail-category'),
      },
      {
        name: 'detail back link',
        locator: page.getByTestId('task-detail-back'),
      },
    ]);

    await page.getByTestId('task-detail-edit').click();
    await expect(page.getByTestId('task-edit-modal')).toBeVisible();
    await expectReadableText([
      {
        name: 'edit heading',
        locator: page.getByRole('heading', { name: 'Edit task' }),
      },
      {
        name: 'edit title input',
        locator: page.getByTestId('task-edit-title'),
      },
      {
        name: 'edit description input',
        locator: page.getByTestId('task-edit-description'),
      },
      {
        name: 'edit category input',
        locator: page.getByTestId('task-edit-category'),
      },
      { name: 'edit tags input', locator: page.getByTestId('task-edit-tags') },
      {
        name: 'edit cancel button',
        locator: page.getByTestId('task-edit-cancel'),
      },
    ]);
    await page.getByTestId('task-edit-cancel').click();

    await page.getByTestId('task-detail-delete').click();
    await expect(page.getByTestId('task-delete-modal')).toBeVisible();
    await expectReadableText([
      {
        name: 'delete heading',
        locator: page.getByRole('heading', { name: 'Delete task' }),
      },
      {
        name: 'delete confirmation copy',
        locator: page.getByTestId('task-delete-modal').locator('header p'),
      },
      {
        name: 'delete cancel button',
        locator: page.getByTestId('task-delete-cancel'),
      },
    ]);
  });
});
