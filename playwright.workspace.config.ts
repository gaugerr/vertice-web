import { defineConfig } from '@playwright/test';
import base from './playwright.config';
// Layout do app principal com espaços (Financeiro, /espaco, Ajustes), no servidor de verificação.
export default defineConfig({
  ...base,
  testDir: './e2e-workspace',
  projects: [{ name: 'workspace-chromium', use: { browserName: 'chromium' } }],
  use: { ...base.use, baseURL: 'http://127.0.0.1:4174', serviceWorkers: 'block' },
  webServer: {
    command: 'npx vite --config e2e-workspace/vite.config.ts',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: !process.env.CI,
  },
});
