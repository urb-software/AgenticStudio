import { defineConfig, devices } from '@playwright/test';

// Run through `pnpm e2e:smoke` (tests/e2e/run-smoke.mjs), which starts the built apps
// against throwaway PostgreSQL and Redis and sets E2E_BASE_URL and E2E_OPERATOR_PASSWORD.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  // A flaky smoke test is a bug to fix, never retried until green (quality.md §3).
  retries: 0,
  forbidOnly: true,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL,
    trace: 'retain-on-failure',
  },
  // The same journey on the primary desktop width and on a phone (#43); both Chromium.
  // The token test has a desktop project of its own.
  projects: [
    {
      name: 'desktop',
      testIgnore: 'api-token.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'phone',
      testIgnore: 'api-token.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    // The API token test (desktop width): nothing is recorded, as a trace would hold the
    // token's show-once dialog and its request headers.
    {
      name: 'desktop-token',
      testMatch: 'api-token.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        trace: 'off',
        screenshot: 'off',
        video: 'off',
      },
    },
  ],
});
