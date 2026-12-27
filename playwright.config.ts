import { defineConfig, devices } from '@playwright/test';

const baseURL: string = new URL(
  process.env.BASE_URL || '/',
  'http://127.0.0.1:4173',
).href.replace(/\/?$/, '/');

export default defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL,
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
