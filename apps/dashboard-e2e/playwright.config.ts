import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { workspaceRoot } from '@nx/devkit';

// For CI, you may want to set BASE_URL to the deployed application.
const dashboardURL =
  process.env['E2E_DASHBOARD_URL'] ||
  process.env['BASE_URL'] ||
  'http://localhost:4200';
const dashboardPort = new URL(dashboardURL).port || '4200';
const baseURL = process.env['BASE_URL'] || dashboardURL;

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// require('dotenv').config();

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  ...nxE2EPreset(__filename, { testDir: './src' }),
  // Real-mode (LLM_USE_REAL=1) tolerance. Stub-mode tests finish in
  // <2s, so this only matters when the dashboard's chat panel triggers
  // real OpenAI round-trips (intent classify + RAG embed + chat
  // completion). 60s is comfortable for chained calls plus the OpenAI
  // SDK's default retries.
  timeout: 60_000,
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    baseURL,
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: 'npx nx run api:serve',
      url: 'http://localhost:3000',
      reuseExistingServer: true,
      cwd: workspaceRoot,
      timeout: 120_000,
    },
    {
      command: `npx nx run dashboard:serve --port=${dashboardPort}`,
      url: dashboardURL,
      reuseExistingServer: true,
      cwd: workspaceRoot,
      timeout: 120_000,
    },
  ],
  // Chromium is the default and what `npm run validate:e2e:dashboard`
  // exercises. Firefox + WebKit projects only register when
  // `E2E_ALL_BROWSERS=1` is set — useful for cross-browser polish runs
  // without paying the 3x cost on every CI invocation. The walkthrough
  // demo records on Chromium, so it's the canonical surface.
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },

    ...(process.env['E2E_ALL_BROWSERS'] === '1'
      ? [
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
          },
          {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] },
          },
        ]
      : []),

    // Uncomment for mobile browsers support
    /* {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 5'] },
    },
    {
      name: 'Mobile Safari',
      use: { ...devices['iPhone 12'] },
    }, */

    // Uncomment for branded browsers
    /* {
      name: 'Microsoft Edge',
      use: { ...devices['Desktop Edge'], channel: 'msedge' },
    },
    {
      name: 'Google Chrome',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    } */
  ],
});
