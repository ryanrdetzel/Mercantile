import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:5367';
export default defineConfig({
  testMatch: '**/tests/*.spec.ts',
  use: { baseURL },
  webServer: {
    command: 'node server/index.ts',
    url: baseURL,
    env: { PORT: '5367', MERCANTILE_DB: ':memory:', MERCANTILE_PASSWORD: 'local-browser-session' },
  },
});
