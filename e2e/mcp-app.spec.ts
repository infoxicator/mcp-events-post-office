import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

function parseReply(body: string) {
  const data = body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body;
  return JSON.parse(data);
}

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

for (const field of ['url', 'endpoint'] as const) {
  test(`MCP App can mount from only structuredContent.${field}`, async ({ page }, testInfo) => {
    const appUrl = testInfo.config.metadata.appUrl;
    await page.route(appUrl + '/mcp', async route => {
      const request = route.request();
      const message = request.method() === 'POST' ? request.postDataJSON() : undefined;
      if (message?.method !== 'tools/call' || message.params?.name !== 'open_post_office') {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const json = parseReply(await response.text());
      json.result.structuredContent = { [field]: json.result.structuredContent[field] };
      delete json.result._meta;
      await route.fulfill({ status: response.status(), json, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    const room = `address-${field}-${Date.now()}`;
    await page.goto('/?room=' + room);
    await expect(page.locator('#host-status')).toHaveText('Connected');
    const app = page.frameLocator('#app-frame').frameLocator('iframe');
    await expect(app.getByText(room, { exact: true }).first()).toBeVisible();
    await expect(app.getByRole('button', { name: 'Launch Stand-in' })).toBeEnabled();
  });
}

test('MCP Wire log clears stale traffic when a room comes back with a new boot', async ({ page, request }, testInfo) => {
  const room = 'wire-restart-' + Date.now();
  const base = `${testInfo.config.metadata.appUrl}/r/`;
  const roomUrl = base + room;
  await page.goto(roomUrl);
  const customer = page.locator('[data-event-card="postoffice.customer"]');
  await customer.locator('summary').click();
  await customer.getByRole('button', { name: 'Arrived' }).click();
  await page.getByRole('button', { name: 'Wire log' }).click();
  await expect(page.locator('.wire-row')).toContainText('postoffice.customer · arrived');

  const restored = await request.post(base + room + '-restored/trigger', { data: { event: 'street.happening', kind: 'moths' } });
  expect(restored.ok()).toBe(true);
  let starting = true;
  await page.route(roomUrl + '/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/state') && starting) {
      starting = false;
      await route.fulfill({ status: 503, json: { error: 'The office is restarting.' } });
      return;
    }
    const response = await route.fetch({ url: url.href.replace(room + '/', room + '-restored/') });
    const json = await response.json();
    await route.fulfill({ status: response.status(), json: json.room ? { ...json, room } : json });
  });
  await expect(page.locator('[data-room-status]')).toHaveText('Reconnecting…');
  await expect(page.locator('[data-room-status]')).toHaveText('STANDBY');
  await expect(page.locator('.wire-row')).toHaveCount(1);
  await expect(page.locator('.wire-row')).toContainText('street.happening · moths');
  await expect(page.locator('[data-wire-count]')).toHaveText('1');
  await expect(customer.getByRole('button', { name: 'Arrived' })).toBeEnabled();
});

test('MCP event cards drive live webhook traffic and scene feedback in the sandbox', async ({ page, request }, testInfo) => {
  const appUrl: string = testInfo.config.metadata.appUrl;
  const room = 'webhook-scene-' + Date.now();
  const roomUrl = `${appUrl}/r/${room}`;
  const callback = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const { challenge } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(challenge ? { challenge } : {}));
  });
  callback.listen(0, '127.0.0.1');
  await once(callback, 'listening');
  try {
    const address = callback.address();
    if (!address || typeof address === 'string') throw new Error('The receiver has no port.');
    const url = `http://127.0.0.1:${address.port}/hooks`;
    const secret = 'whsec_' + randomBytes(32).toString('base64');
    const rpc = async (method: string, params: object) => {
      const response = await request.post(roomUrl + '/mcp', {
        headers: { Accept: 'application/json, text/event-stream' },
        data: { jsonrpc: '2.0', id: 1, method, params },
      });
      expect(response.ok()).toBe(true);
      return parseReply(await response.text());
    };
    const tool = async (name: string, args: object) => {
      const { result } = await rpc('tools/call', { name, arguments: args });
      expect(result.isError).toBe(false);
    };

    await page.goto('/?room=' + room);
    await expect(page.locator('#host-status')).toHaveText('Connected');
    const app = page.frameLocator('#app-frame').frameLocator('iframe');
    const bubble = (text: string) => app.locator('.comic-pop').getByText(text, { exact: true });
    const bell = app.locator('.scene-bell');
    await app.getByRole('button', { name: 'Knock knock' }).click();
    await expect(bubble('KNOCK KNOCK')).toBeVisible();
    await expect(bell).toHaveClass(/in-motion/);

    for (const name of ['postoffice.customer', 'sorting.timer']) {
      const { result } = await rpc('events/subscribe', { name, delivery: { mode: 'webhook', url, secret } });
      expect(result.id).toBeTruthy();
    }
    await expect(app.locator('[data-room-status]')).toHaveText('OPEN · 2 webhooks');
    await expect(bubble('OPEN!')).toBeVisible();
    const wireLog = app.getByRole('button', { name: 'Wire log' });
    const incrementalLog = (url: string) => url.startsWith(roomUrl + '/log?') && Number(new URL(url).searchParams.get('cursor')) > 0;
    await wireLog.click();
    await expect(app.locator('.wire-row').filter({ hasText: /events\/subscribe result.*sorting\.timer/ })).toBeVisible();
    const caughtUp = await page.waitForRequest(req => incrementalLog(req.url()));
    await page.waitForRequest(req => req.url() === caughtUp.url());
    const count = Number(await app.locator('[data-wire-count]').textContent());

    const customer = app.locator('[data-event-card="postoffice.customer"]');
    await customer.locator('summary').click();
    await expect(customer.getByText('A customer arrives, grumbles as patience drops, or leaves.')).toBeVisible();
    await expect(customer.getByLabel('Example payload')).toContainText('"kind": "arrived"');
    await expect(customer.locator('[data-stat="webhooks"]')).toHaveText('1');
    await customer.getByRole('button', { name: 'Arrived' }).click();
    await expect(app.locator('.flight-layer [data-flight="packet"]').first()).toBeVisible();
    await expect(bubble('!').first()).toBeVisible();
    await expect(customer.locator('[data-stat="pushed"]')).toHaveText(/[1-9]/);
    await expect(app.locator('.wire-row').filter({ hasText: /webhook.*postoffice\.customer · delivered/ }).first()).toBeVisible();
    expect(Number(await app.locator('[data-wire-count]').textContent())).toBeGreaterThan(count);
    await expect(wireLog).toHaveAttribute('aria-expanded', 'true');

    await tool('process', { item: 'postcard' });
    await expect(bubble('SCAN!')).toBeVisible();
    const timer = app.locator('[data-event-card="sorting.timer"]');
    await timer.locator('summary').click();
    await expect(timer.getByText(/station finishes sorting after 8–30 seconds/)).toBeVisible();
    await expect(timer.getByLabel('Example payload')).toContainText('"state": "ready"');
    await timer.getByRole('button', { name: 'Ready' }).click();
    await expect(app.locator('#scale')).toHaveAttribute('data-status', 'ready');
    await expect(bell).toHaveClass(/in-motion/);
    await expect(bubble('DING!')).toBeVisible();
    await expect(timer.locator('[data-stat="pushed"]')).toHaveText('1');

    const response = await request.get(roomUrl + '/state');
    const state = await response.json();
    await tool('dispatch', { customer_id: state.customers.find((entry: { item: string }) => entry.item === 'postcard').id });
    await expect(bubble('SENT!')).toBeVisible();
    await expect(app.locator('.flight-layer [data-flight="coin"]')).toContainText(/\+\d/);
    await expect(app.locator('.jar-art')).toHaveClass(/coin-drop/);

    await timer.getByRole('button', { name: 'Ready' }).click();
    const press = app.getByRole('button', { name: 'Stamper 1', exact: true });
    await expect(press).toHaveAttribute('data-status', 'ready');
    await press.press('Enter');
    await expect(press).toHaveAttribute('data-status', 'jammed');
    await expect(bubble('OH NO!')).toBeVisible();
    await tool('clear', { station: 'press-1' });
    await expect(bubble('WHOOSH!')).toBeVisible();
    await expect(app.locator('.flight-layer [data-flight="parcel"]')).toBeVisible();
    await expect(bubble('CLINK!')).toBeVisible();

    for (const name of ['postoffice.customer', 'sorting.timer']) {
      expect((await rpc('events/unsubscribe', { name, delivery: { mode: 'webhook', url } })).result).toEqual({});
    }
    await expect(app.locator('.wire-row').filter({ hasText: /events\/unsubscribe result.*sorting\.timer/ })).toBeVisible();
    await expect(app.getByText('Office unavailable', { exact: true })).toHaveCount(0);
  } finally {
    await new Promise<void>(resolve => callback.close(() => resolve()));
  }
});
