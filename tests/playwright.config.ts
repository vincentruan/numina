import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:5173',
    viewport: { width: 390, height: 844 },
    // httpOnly cookies require credentials to be sent
    // Axios uses withCredentials: true — browser context handles this automatically
  },

  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
      },
    },
    {
      // WebKit runs only the standalone tabbar spec (no backend needed).
      // The remaining specs stay Chromium-only; see tests/AGENTS.md.
      name: 'webkit',
      testMatch: /floating-tabbar\.spec\.ts/,
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
})
