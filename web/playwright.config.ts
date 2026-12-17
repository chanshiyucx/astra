import { defineConfig, devices } from '@playwright/test'
import { APP_PORT } from './e2e/fixtures.ts'

const baseURL = `http://localhost:${APP_PORT}`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      // The installed Chrome; `pnpm exec playwright install chromium` and
      // dropping `channel` switches to Playwright's own build.
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: {
    command: 'node e2e/server.ts',
    url: baseURL,
    // The first run builds the app.
    timeout: 240_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    reuseExistingServer: !process.env.CI,
  },
})
