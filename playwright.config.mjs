// Tests de la versión web. Corren en modo local (sin Supabase), contra web/ servido tal cual.
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.WB_TEST_PORT || 8765);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['json', { outputFile: 'test-results/report.json' }]] : 'list',
  use: {
    baseURL: process.env.WB_BASE_URL || `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Con WB_BASE_URL (por ejemplo, un entorno de preview) no se levanta el servidor local.
  webServer: process.env.WB_BASE_URL ? undefined : {
    command: `node tests/static-server.mjs ${port}`,
    url: `http://127.0.0.1:${port}/index.html`,
    reuseExistingServer: !process.env.CI,
  },
});
