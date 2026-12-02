import { expect, test } from '@playwright/test';

test('MCP App renders and works from a distinct sandbox origin', async ({ page, request }, testInfo) => {
  const appUrl = testInfo.config.metadata.appUrl;
  const room = 'sandbox-stamp-' + Date.now();
  await page.goto('/?room=' + room);
  await expect(page.locator('#host-status')).toHaveText('Connected');
  const app = page.frameLocator('#app-frame').frameLocator('iframe');
  await expect(app.getByText(room, { exact: true }).first()).toBeVisible();

  const counterAction = app.locator('button[data-counter-primary]');
  await expect(counterAction).toHaveText('Launch Stand-in');
  await counterAction.click();
  await expect(counterAction).toHaveText('Ring Bell');
  await expect(counterAction).toBeEnabled();
  await expect(app.locator('[data-room-status]')).toContainText('3 streams');
  await expect(app.locator('[data-counter-hint]')).toContainText(/Stand-in · [0-5]:\d{2} left/);
  await app.getByRole('button', { name: 'Meteor Rain' }).click();
  await expect.poll(async () => {
    const response = await request.get(appUrl + '/r/' + room + '/state');
    const state = await response.json();
    return { open: state.open, standIn: state.standIn, rain: state.rain };
  }).toEqual({ open: true, standIn: true, rain: true });

  await app.getByRole('button', { name: 'Mail Shuttle' }).click();
  const cooper = app.locator('.customer-slot').filter({ hasText: /Cooper/ });
  await expect(cooper.locator('.visitor-character')).toHaveAttribute('href', '#visitor-dog');

  const channel = app.locator('[data-event-card="street.happening"]');
  await channel.locator('summary').click();
  await expect(channel.locator('[data-stat="pushed"]')).toHaveText(/[1-9]/);
  await expect(channel.locator('[data-stat="cursor"]')).not.toHaveText('—');
  const endpoint = appUrl + '/r/' + room + '/mcp';
  const version = '2026-07-28';
  const rpc = (method: string, name: string, args = {}) => request.post(endpoint, {
    headers: {
      Accept: 'application/json, text/event-stream',
      'Mcp-Protocol-Version': version, 'Mcp-Method': method, 'Mcp-Name': name,
    },
    data: {
      jsonrpc: '2.0', id: 1, method, params: {
        name, arguments: args, _meta: {
          'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    },
  });
  expect((await (await rpc('events/poll', 'street.happening')).json()).result.events).toEqual([]);
  expect((await (await rpc('tools/call', 'clear', { station: 'missing' })).json()).result.isError).toBe(true);
  await app.getByRole('button', { name: 'Wire log' }).click();
  const quiet = app.getByRole('checkbox', { name: 'Heartbeats' });
  const pollRows = app.locator('.wire-row').filter({ hasText: /events\/poll/ });
  await expect(quiet).toBeVisible();
  await expect(pollRows).toHaveCount(0);
  await quiet.check();
  await expect(pollRows).toHaveCount(2);
  await quiet.uncheck();
  await expect(pollRows).toHaveCount(0);
  const errorRow = app.locator('.wire-row[data-error="true"]').filter({ hasText: /tools\/call result.*clear/ });
  await errorRow.locator('summary').click();
  await expect(errorRow.locator('pre')).toContainText('"isError": true');
  const entry = app.locator('.wire-row').filter({ hasText: /notifications\/events\/event.*street\.happening/ }).first();
  await entry.locator('summary').click();
  await expect(entry.locator('pre')).toContainText('street.happening');

  await app.getByRole('button', { name: 'Expand app' }).click();
  await expect(page.locator('body')).toHaveClass('fullscreen');
  await app.locator('[data-display]').click();
  await expect(page.locator('body')).not.toHaveClass('fullscreen');

  await page.getByRole('button', { name: 'Close app' }).click();
  await expect(page.locator('#host-status')).toHaveText('App closed');
});

test('MCP Post Office shares a room between standalone visitors', async ({ page, browser }, testInfo) => {
  const appUrl = testInfo.config.metadata.appUrl;
  const room = 'shared-parcel-' + Date.now();
  const url = appUrl + '/r/' + room;
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Space Post Office' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'On the wire' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'fast-agent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mail Shuttle' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Power Flicker' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Knock knock' })).toBeVisible();
  await page.getByRole('tab', { name: 'Python' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Python' })).toContainText('uv run clerk.py');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'download clerk.py' }).click();
  expect((await download).suggestedFilename()).toBe('clerk.py');

  const guest = await browser.newPage();
  try {
    await guest.goto(url);
    await page.getByRole('button', { name: 'Space Goose' }).click();
    await expect(guest.locator('[data-feed]').getByText('Space Goose', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Reset score' }).click();
    await expect(page.getByRole('button', { name: 'Confirm reset' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm reset' }).click();
    await expect(page.getByText('Shift reset.', { exact: true })).toBeVisible();
  } finally {
    await guest.close();
  }
});
