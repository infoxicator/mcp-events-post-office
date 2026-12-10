import { expect, test, type Page } from '@playwright/test';
import { EVENTS_EXTENSION, PROTOCOL_VERSION } from '../server/events';

function mcp(endpoint: string, method: string, params: Record<string, unknown> = {}, signal?: AbortSignal) {
  return fetch(endpoint, {
    method: 'POST', signal,
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'Mcp-Protocol-Version': PROTOCOL_VERSION, 'Mcp-Method': method,
      ...(typeof params.name === 'string' && { 'Mcp-Name': params.name }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {
      ...params, _meta: {
        'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
        'io.modelcontextprotocol/clientCapabilities': { extensions: { [EVENTS_EXTENSION]: {} } },
      },
    } }),
  });
}

async function reply(endpoint: string, method: string, params?: Record<string, unknown>) {
  const response = await mcp(endpoint, method, params);
  const body = await response.text();
  return JSON.parse(body.startsWith('event:') ? body.split('\n').find(line => line.startsWith('data: '))!.slice(6) : body);
}

async function captureClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (value: string) => { document.documentElement.dataset.questClipboard = value; },
    } });
  });
}

test('MCP Workbench Quest opens standalone, copies setup, switches modes, and supports scoped MCP', async ({ page }, testInfo) => {
  const appUrl = testInfo.config.metadata.appUrl;
  const room = 'quest-browser-' + Date.now();
  const endpoint = appUrl + '/r/' + room + '/mcp';
  await captureClipboard(page);
  await page.goto(appUrl + '/r/' + room);
  await expect(page.getByRole('heading', { name: 'Workbench Quest' })).toBeVisible();
  // The hosted page leads with this server's own endpoint and the room the visitor is looking at.
  const connect = page.getByRole('region', { name: 'Connect' });
  await expect(connect.locator('.connection-box code')).toHaveText(appUrl + '/mcp');
  await expect(page.getByText('Set up the request yourself', { exact: true })).toHaveCount(0);
  const setup = page.getByRole('list', { name: 'Set up the game in Postman' });
  await expect(setup).toBeVisible();
  await expect(setup.locator(':scope > li > b:first-child')).toHaveText([
    'Create a new MCP request.', 'Add the script.', 'Save it to a collection.', 'Run it.',
  ]);
  await expect(setup).toContainText('room = ' + room);
  await connect.getByRole('button', { name: 'Copy MCP URL' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-quest-clipboard', appUrl + '/mcp');
  await setup.getByRole('button', { name: 'Copy room code' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-quest-clipboard', room);
  await setup.getByText('View script', { exact: true }).click();
  await expect(setup.locator('pre')).toContainText('pm.collectionVariables');
  await page.getByRole('button', { name: 'Copy After response script' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-quest-clipboard', /office_jammed_station/);

  // The sticky quest panel must never slide over the cards below the counter.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const wireLog = page.locator('[data-wire-toggle]');
  await wireLog.click();
  await expect(wireLog).toHaveAttribute('aria-expanded', 'true');
  await wireLog.click();
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  for (const card of ['.connect-panel', '.wire-panel']) {
    expect((await box(card)).x + (await box(card)).width).toBeLessThanOrEqual((await box('.quest-panel')).x);
  }

  await page.getByRole('button', { name: 'Collapse quest' }).click();
  await expect(page.getByRole('heading', { name: 'Launch & Pin the App' })).toBeHidden();
  await page.getByRole('button', { name: 'Expand quest' }).click();
  await expect(page.getByRole('heading', { name: 'Launch & Pin the App' })).toBeVisible();
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workbench Quest' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Controls' })).toBeVisible();
  // Sandbox explains itself and drops the Connect card, which only holds the Quest's Postman setup.
  await expect(page.getByRole('heading', { name: 'Connect' })).toBeHidden();
  const sandbox = page.getByRole('region', { name: 'Sandbox' });
  await expect(sandbox).toContainText('no missions, checks, or hints');
  await page.getByRole('button', { name: 'Copy MCP endpoint' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-quest-clipboard', endpoint);
  await sandbox.getByRole('button', { name: 'Back to Quest' }).click();
  await expect(page.getByRole('heading', { name: 'Connect' })).toBeVisible();
  await expect(sandbox).toBeHidden();
  await reply(endpoint, 'events/list');
  await reply(endpoint, 'tools/call', { name: 'look', arguments: {} });
  await expect(page.getByText('Mission complete · App Pilot', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View in Wire log' }).click();
  await expect(page.locator('#wire-drawer .wire-highlight')).toContainText('look');
  await page.getByRole('button', { name: 'Next Mission →' }).click();
  await expect(page.getByRole('heading', { name: 'Wire Variables to Push' })).toBeVisible();
});

test('MCP Workbench Quest follows push, poll, and recovery in a narrow inline sandbox', async ({ page, request }, testInfo) => {
  const appUrl = testInfo.config.metadata.appUrl;
  const endpoint = appUrl + '/mcp';
  const room = 'quest-inline-' + Date.now();
  await captureClipboard(page);
  await page.setViewportSize({ width: 410, height: 760 });
  await page.goto('/?room=' + room);
  const app = page.frameLocator('#app-frame').frameLocator('iframe');
  const root = app.locator('#post-office-root');
  await expect(root).toHaveClass(/embedded/);
  await expect(app.getByRole('heading', { name: 'Launch & Pin the App' })).toBeVisible();
  expect(await root.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await expect(app.getByRole('region', { name: 'Live service counter' })).toBeVisible();
  await app.getByText('Set up the request yourself', { exact: true }).click();
  await app.getByRole('button', { name: 'Copy MCP URL' }).click();
  await expect(app.locator('html')).toHaveAttribute('data-quest-clipboard', endpoint);

  const tool = (name: string, args: object = {}) => reply(endpoint, 'tools/call', { name, arguments: { room, ...args } });
  const opened = await tool('open_post_office');
  const filter = opened.result.structuredContent.event_filter;
  const controller = new AbortController();
  const streams: ReadableStreamDefaultReader[] = [];
  const push = async (name: string) => {
    const res = await mcp(endpoint, 'events/stream', { name, arguments: filter }, controller.signal);
    const reader = res.body!.getReader();
    streams.push(reader);
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain('notifications/events/active');
  };
  const next = async (rank: string) => {
    await expect(app.getByText('Mission complete · ' + rank, { exact: true })).toBeVisible();
    await app.getByRole('button', { name: 'Next Mission →' }).click();
  };
  try {
    await tool('look');
    await next('App Pilot');
    // Send the room without its key, so the hint is routed to this test's room even when other tests run in parallel.
    const failed = await reply(endpoint, 'events/poll', { name: 'customer.status', arguments: { room } });
    expect(failed.error.code).toBe(-32024);
    await expect(app.getByText('Guard Feedback · Check the room filter')).toBeVisible();
    await app.getByRole('button', { name: 'Inspect in Wire log' }).click();
    await expect(app.locator('.wire-highlight')).toContainText('-32024');
    await app.getByRole('button', { name: 'Dismiss Guard Feedback' }).click();
    await expect(app.getByText('Guard Feedback · Check the room filter')).toBeHidden();

    await push('customer.status');
    await app.getByRole('button', { name: 'Summon Cooper' }).click();
    await next('Signal Listener');

    await app.getByText('Prefer pasting JSON?', { exact: true }).click();
    await app.getByRole('button', { name: 'Copy Start sorting an order JSON' }).click();
    await expect(app.locator('html')).toHaveAttribute('data-quest-clipboard', /"method": "tools\/call"[\s\S]*"name": "process"[\s\S]*office_item/);
    const firstPoll = await reply(endpoint, 'events/poll', { name: 'station.status', arguments: filter });
    const look = (await tool('look')).result.structuredContent;
    const cooper = look.customers.find((customer: { name: string }) => customer.name === 'Cooper');
    await tool('process', { item: cooper.item });
    const trigger = await request.post(appUrl + '/r/' + room + '/trigger', {
      data: { event: 'station.status', kind: 'ready', station: 'scale' },
    });
    expect(trigger.ok()).toBe(true);
    const readyPoll = await reply(endpoint, 'events/poll', { name: 'station.status', arguments: filter, cursor: firstPoll.result.cursor });
    expect(readyPoll.result.events.map((event: { data: { state: string } }) => event.data.state)).toContain('ready');
    await tool('dispatch', { customer_id: cooper.id });
    await next('Counter Clerk');

    const copyCursor = app.getByRole('button', { name: 'Copy Cursor' });
    await expect(copyCursor).toBeDisabled();
    await app.getByRole('button', { name: 'Trigger Space Goose' }).click();
    await expect(copyCursor).toBeEnabled();
    await copyCursor.click();
    const cursor = await app.locator('[aria-label="Checkpoint cursor"]').textContent();
    expect(cursor).toMatch(/^[0-9a-f]+:\d+$/);
    await expect(app.locator('html')).toHaveAttribute('data-quest-clipboard', cursor!);
    const replay = await reply(endpoint, 'events/poll', { name: 'office.incident', arguments: filter, cursor });
    expect(replay.result.events[0].data.kind).toBe('goose');
    await next('Cursor Navigator');

    await app.getByRole('button', { name: 'Start Jam Drill' }).click();
    await expect(app.locator('.quest-checklist li').first()).toHaveAttribute('data-done', 'true');
    const jam = (await tool('look')).result.structuredContent;
    const customer = jam.customers.find((entry: { mood: string }) => entry.mood === 'grumbling');
    const station = jam.stations.find((entry: { status: string }) => entry.status === 'jammed');
    await tool('say', { customer_id: customer.id, text: 'Thanks for waiting.' });
    await tool('clear', { station: station.id });
    await next('Chaos Dispatcher');
    await app.getByRole('button', { name: 'Fire Test Event' }).click();
    await expect(app.locator('[data-feed]').getByText('Power Flicker', { exact: true })).toBeVisible();
    await app.getByRole('button', { name: 'Skip Bonus (Graduate)' }).click();
    await expect(app.getByRole('heading', { name: 'Quest graduation' })).toBeVisible();
    await expect(app.locator('.quest-totals')).toContainText('Star Coins');
    await app.getByRole('button', { name: 'Replay Quest' }).click();
    await expect(app.getByRole('heading', { name: 'Launch & Pin the App' })).toBeVisible();
  } finally {
    controller.abort();
    await Promise.allSettled(streams.map(reader => reader.cancel()));
  }
});
