import fs from 'node:fs';

import { defineConfig } from '@playwright/test';

const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: '.',
  testMatch: ['design-ux.spec.ts', 'journeys.spec.ts'],
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // CI'da gecici ag/zamanlama hatalari icin 1 yeniden deneme
  retries: process.env.CI ? 1 : 0,
  reporter: [['line'], ['json', { outputFile: 'test-results/design-ux.json' }]],
  webServer: {
    command: 'pnpm --filter @flixy/web exec sirv ../mobile/dist --single --dotfiles --port 8090',
    url: 'http://localhost:8090',
    timeout: 120_000,
    reuseExistingServer: false,
  },
  use: {
    baseURL: 'http://localhost:8090',
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(chromiumPath && fs.existsSync(chromiumPath)
      ? { launchOptions: { executablePath: chromiumPath } }
      : {}),
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
