import { defineConfig } from '@playwright/test';

const appPort = Number(process.env.POST_OFFICE_E2E_PORT ?? 5377);
const appUrl = 'http://127.0.0.1:' + appPort;
const hostUrl = 'http://127.0.0.1:' + (appPort + 1);

export default defineConfig({
  testDir: 'e2e',
  use: {
    baseURL: hostUrl,
    launchOptions: { executablePath: process.env.POST_OFFICE_CHROMIUM },
  },
  webServer: {
    command: 'node --import tsx scripts/mcp-host.ts --start-app',
    env: { PORT: String(appPort), MCP_HOST_PORT: String(appPort + 1), MCP_SERVER_URL: '', POST_OFFICE_LOCAL_WEBHOOKS: '1' },
    url: hostUrl + '/config',
    timeout: 20_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
  metadata: { appUrl },
});
