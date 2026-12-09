import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { EVENTS_EXTENSION, PROTOCOL_VERSION, type Occurrence } from '../server/events';
import { startOffice } from '../server/index';
import type { OfficeSnapshot } from '../server/office';
import type { MissionId, QuestAction, QuestSnapshot } from '../server/quest';
import { afterResponseScript } from '../src/quest-script';

type State = OfficeSnapshot & { quest: QuestSnapshot };
type Filter = { room: string; subscription_key: string };
type Rpc = {
  result?: {
    isError?: boolean;
    structuredContent?: State & { event_filter: Filter; endpoint: string; soothed: boolean };
    events?: Occurrence[];
    cursor?: string;
  };
  error?: { code: number };
  method?: string;
  params?: { name: string; data: Occurrence['data'] };
};

let office: Awaited<ReturnType<typeof startOffice>>;
let id = 0;
beforeAll(async () => {
  const now = Date.now();
  office = await startOffice({ port: 0, production: true, allowLocalWebhooks: true, now: () => now, offlineDelayMs: 300 });
});
afterAll(async () => { await office?.close(); });

function send(method: string, params: Record<string, unknown> = {}, room?: string, signal?: AbortSignal) {
  return fetch(office.origin + (room ? '/r/' + room : '') + '/mcp', {
    method: 'POST', signal,
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'Mcp-Method': method, 'Mcp-Protocol-Version': PROTOCOL_VERSION,
      ...(typeof params.name === 'string' && { 'Mcp-Name': params.name }),
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: ++id, method, params: { ...params, _meta: {
        'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
        'io.modelcontextprotocol/clientCapabilities': { extensions: { [EVENTS_EXTENSION]: {} } },
      } },
    }),
  });
}

async function rpc(method: string, params?: Record<string, unknown>, room?: string): Promise<Rpc> {
  const response = await send(method, params, room);
  const text = await response.text();
  return JSON.parse(text.startsWith('event:') ? text.split('\n').find(line => line.startsWith('data: '))!.slice(6) : text);
}

const call = (room: string, name: string, args: object = {}) => rpc('tools/call', { name, arguments: { room, ...args } });
const state = (room: string) => fetch(`${office.origin}/r/${room}/state`).then(res => res.json() as Promise<State>);

async function action(room: string, path: string, body: object = {}, status = 200) {
  const response = await fetch(`${office.origin}/r/${room}/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  expect(response.status).toBe(status);
  return response.json() as Promise<State>;
}
const quest = (room: string, body: QuestAction, status?: number) => action(room, 'quest', body, status);
const step = (view: State, mission: MissionId, id: string) => view.quest.missions.find(entry => entry.id === mission)?.steps.find(entry => entry.id === id)?.done;

async function openPush(name: string, filter: Filter, controller: AbortController) {
  const response = await send('events/stream', { name, arguments: filter }, undefined, controller.signal);
  expect(response.headers.get('Content-Type')).toContain('text/event-stream');
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  async function next() {
    while (!buffer.includes('\n\n')) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error('The push stream ended.');
      buffer += chunk.value;
    }
    const boundary = buffer.indexOf('\n\n');
    const data = buffer.slice(0, boundary).split('\n').find(line => line.startsWith('data: '));
    buffer = buffer.slice(boundary + 2);
    return JSON.parse(data!.slice(6)) as Rpc;
  }
  expect((await next()).method).toBe('notifications/events/active');
  return next;
}

async function playCore(room: string, verifyGuards = false) {
  const filter = (await call(room, 'open_post_office')).result!.structuredContent!.event_filter;
  expect(step(await state(room), 'm1', 'connect')).toBe(true);
  await rpc('events/list');
  expect((await call(room, 'look')).result?.structuredContent?.open).toBe(true);
  expect((await state(room)).quest.activeMissionId).toBe('m2');
  await quest(room, { action: 'select', mission: 'm2' });

  if (verifyGuards) {
    const error = await rpc('events/poll', { name: 'customer.status' });
    expect(error.error?.code).toBe(-32024);
    const view = await state(room);
    expect(view.quest.guardFeedback).toMatchObject({ title: 'Check the room filter', message: expect.stringContaining('pm.collectionVariables') });
    expect(view.wireLog).toContainEqual(expect.objectContaining({ cursor: view.quest.guardFeedback?.wireCursor, method: 'events/poll result' }));
    await quest(room, { action: 'dismiss-feedback', id: view.quest.guardFeedback!.id });
    expect((await state(room)).quest.guardFeedback).toBeNull();
    const unresolved = await rpc('events/poll', { name: 'customer.status', arguments: { room: '{{office_filter_room}}' } });
    expect(unresolved.error?.code).toBe(-32602);
    expect((await state(room)).quest.guardFeedback?.title).toBe('Check the room filter');
  }

  const controller = new AbortController();
  try {
    const customerEvents = await openPush('customer.status', filter, controller);
    expect(step(await state(room), 'm2', 'arrived')).toBe(false);
    await action(room, 'trigger', { event: 'customer.status', kind: 'arrived' });
    const stranger = (await customerEvents()).params?.data;
    expect(stranger).toMatchObject({ kind: 'arrived' });
    expect(stranger?.name).not.toBe('Cooper');
    expect(step(await state(room), 'm2', 'arrived')).toBe(false);
    // Send the stranger away so Cooper is the only one waiting for a postcard in Mission 3.
    await action(room, 'trigger', { event: 'customer.status', kind: 'left' });
    expect((await customerEvents()).params?.data).toMatchObject({ kind: 'left', customer_id: stranger?.customer_id });
    const seated = await quest(room, { action: 'drill', drill: 'summon-cooper' });
    const customer = seated.customers.find(entry => entry.name === 'Cooper')!;
    expect(customer).toMatchObject({ name: 'Cooper', item: 'postcard' });
    expect((await customerEvents()).params?.data).toMatchObject({ kind: 'arrived', customer_id: customer.id });
    expect((await state(room)).quest.activeMissionId).toBe('m3');

    if (verifyGuards) {
      // Push on station.status doesn't count in Mission 3; the guide asks for poll.
      await openPush('station.status', filter, controller);
      expect((await state(room)).quest.guardFeedback?.title).toBe('Mission 3 uses poll');
      expect(step(await state(room), 'm3', 'poll')).toBe(false);
    }
    const pollTimer = (cursor?: string) => rpc('events/poll', { name: 'station.status', arguments: filter, ...(cursor && { cursor }) });
    const firstPoll = await pollTimer();
    expect(firstPoll.result?.events).toEqual([]);
    expect(step(await state(room), 'm3', 'poll')).toBe(true);
    if (verifyGuards) {
      expect((await call(room, 'process', { item: '{{office_item}}' })).result?.isError).toBe(true);
      expect((await state(room)).quest.guardFeedback?.message).toContain('Check the counter');
      expect((await call(room, 'dispatch', { customer_id: customer.id })).result?.isError).toBe(true);
      expect((await state(room)).quest.guardFeedback?.message).toContain('{{office_order_customer_id}}');
    }
    expect((await call(room, 'process', { item: customer.item })).result?.isError).toBe(false);
    expect(step(await state(room), 'm3', 'ready')).toBe(false);
    await action(room, 'trigger', { event: 'station.status', kind: 'ready', station: 'scale' });
    // The ready step waits for a poll to return the event, not for the event itself.
    expect(step(await state(room), 'm3', 'ready')).toBe(false);
    const readyPoll = await pollTimer(firstPoll.result?.cursor);
    expect(readyPoll.result?.events?.map(event => event.data)).toContainEqual({ state: 'ready', station: 'scale', item: customer.item, customer_id: customer.id });
    expect(step(await state(room), 'm3', 'ready')).toBe(true);
    expect((await call(room, 'dispatch', { customer_id: customer.id })).result?.isError).toBe(false);
    expect((await state(room)).score.coins).toBeGreaterThan(0);

    await quest(room, { action: 'select', mission: 'm4' });
    const street = verifyGuards ? await openPush('office.incident', filter, controller) : undefined;
    const missed = street
      ? await quest(room, { action: 'drill', drill: 'goose-checkpoint' })
      : await action(room, 'happening', { type: 'goose' });
    const checkpoint = missed.quest.missions.find(entry => entry.id === 'm4')!.checkpointCursor!;
    expect(checkpoint).toMatch(new RegExp(`^${missed.boot}:\\d+$`));
    if (street) expect((await street()).params?.data.kind).toBe('goose');
    if (verifyGuards) {
      const channel = missed.subscriptions!.find(entry => entry.name === 'office.incident')!;
      for (const cursor of [undefined, channel.cursor, '{{office_cursor}}']) {
        const empty = await rpc('events/poll', { name: channel.name, arguments: filter, cursor });
        if (!cursor?.startsWith('{{')) expect(empty.result?.events).toEqual([]);
        expect((await state(room)).quest.guardFeedback?.message).toContain('Subscription options → cursor');
      }
    }
    const replay = await rpc('events/poll', { name: 'office.incident', arguments: filter, cursor: checkpoint });
    expect(replay.result?.events).toContainEqual(expect.objectContaining({ data: expect.objectContaining({ kind: 'goose' }) }));
    expect((await state(room)).quest.activeMissionId).toBe('m5');

    if (verifyGuards) {
      await call(room, 'clear', { station: 'press-1' });
      expect((await state(room)).quest.guardFeedback?.title).toContain('idle');
      await call(room, 'say', { text: 'Hello' });
      expect((await state(room)).quest.guardFeedback?.message).toContain('{{office_customer_id}}');
    }
    await quest(room, { action: 'drill', drill: 'jam-drill' });
    expect((await customerEvents()).params?.data.kind).toBe('arrived');
    expect((await customerEvents()).params?.data.kind).toBe('grumbling');
    const jamPoll = await pollTimer(readyPoll.result?.cursor);
    expect(jamPoll.result?.events?.map(event => event.data.state)).toContain('jammed');
    const view = (await call(room, 'look')).result?.structuredContent!;
    const grumbling = view.customers.find(entry => entry.mood === 'grumbling')!;
    const jammed = view.stations.find(entry => entry.status === 'jammed')!;
    expect(jammed.id).toMatch(/^press-/);
    const say = await call(room, 'say', { customer_id: grumbling.id, text: 'Thanks for waiting.' });
    expect(say.result?.structuredContent?.soothed).toBe(true);
    expect((await call(room, 'clear', { station: jammed.id })).result?.isError).toBe(false);
    expect((await state(room)).quest).toMatchObject({ activeMissionId: 'm6', completedCount: 5, rank: 'Chaos Dispatcher' });
    return filter;
  } finally {
    controller.abort();
  }
}

test('graduates through six missions and a verified signed webhook over real MCP HTTP', async () => {
  const room = 'quest-graduation';
  const filter = await playCore(room, true);
  await quest(room, { action: 'select', mission: 'm6' });
  const key = randomBytes(32);
  const received: { data: { type?: string; challenge?: string; name?: string }; signed: boolean }[] = [];
  const callback = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const bytes of req) chunks.push(bytes);
    const body = Buffer.concat(chunks).toString();
    const data = JSON.parse(body);
    const signature = createHmac('sha256', key).update(`${req.headers['webhook-id']}.${req.headers['webhook-timestamp']}.${body}`).digest('base64');
    received.push({ data, signed: req.headers['webhook-signature'] === `v1,${signature}` });
    if (data.type === 'verification') res.setHeader('Content-Type', 'application/json').end(JSON.stringify({ challenge: data.challenge }));
    else res.writeHead(204).end();
  }).listen(0, '127.0.0.1');
  await once(callback, 'listening');
  try {
    const address = callback.address();
    if (!address || typeof address === 'string') throw new Error('Callback did not bind.');
    const subscription = await rpc('events/subscribe', {
      name: 'office.incident', arguments: filter,
      delivery: { mode: 'webhook', url: `http://127.0.0.1:${address.port}`, secret: 'whsec_' + key.toString('base64') },
    });
    expect(subscription.error).toBeUndefined();
    expect(step(await state(room), 'm6', 'subscribe')).toBe(true);
    expect(step(await state(room), 'm6', 'deliver')).toBe(false);
    const webhookLog = async () => (await state(room)).quest.missions[5].webhookLog ?? [];
    // The log shows the signed challenge exactly as sent, without the secret.
    expect((await webhookLog())[0]).toMatchObject({
      kind: 'verification', outcome: 'echoed', status: 200, attempt: 1,
      headers: { 'webhook-id': expect.stringMatching(/^msg_verification_/), 'webhook-signature': expect.stringMatching(/^v1,/) },
    });
    expect(JSON.stringify(await webhookLog())).not.toContain(key.toString('base64'));

    await quest(room, { action: 'drill', drill: 'webhook-ping' });
    await expect.poll(async () => step(await state(room), 'm6', 'deliver')).toBe(true);
    expect((await webhookLog())[0]).toMatchObject({ kind: 'event', name: 'office.incident', outcome: 'delivered', status: 204 });

    // Still sending MCP requests while the delayed event fires: it counts as connected, so only a hint.
    await quest(room, { action: 'drill', drill: 'webhook-offline' });
    expect((await state(room)).quest.missions[5].offlineFiresAt).toBeGreaterThan(Date.now());
    const busy = Date.now() + 400;
    while (Date.now() < busy) { await rpc('events/poll', { name: 'customer.status', arguments: filter }); await new Promise(resolve => setTimeout(resolve, 50)); }
    await expect.poll(async () => (await state(room)).quest.guardFeedback?.title).toBe('Postman was still connected');
    expect(step(await state(room), 'm6', 'offline')).toBe(false);

    // Quiet this time, so the webhook is the only way the event can arrive.
    await quest(room, { action: 'drill', drill: 'webhook-offline' });
    await expect.poll(async () => step(await state(room), 'm6', 'offline'), { timeout: 3_000 }).toBe(true);
    await expect.poll(async () => (await state(room)).quest).toMatchObject({
      graduated: true, completedCount: 6, rank: 'Galactic Postmaster', bonusSkipped: false,
      totals: { coins: expect.any(Number), pushed: expect.any(Number), polled: expect.any(Number), webhooked: 3 },
    });
    const flicker = { data: expect.objectContaining({ name: 'office.incident', data: { kind: 'flicker', text: expect.any(String) } }), signed: true };
    expect(received).toEqual([{ data: { type: 'verification', challenge: expect.any(String) }, signed: true }, flicker, flicker, flicker]);
    const result = await state(room);
    expect(result.quest.totals.coins).toEqual(result.score.coins);
    expect(result.quest.missions[5].wireMethodHint?.method).toBe('webhook');
  } finally {
    await new Promise<void>(resolve => callback.close(() => resolve()));
  }
});

test('supports skipping the bonus, reviewing a completed mission, and replaying with live connections', async () => {
  const room = 'quest-skip';
  const filter = await playCore(room);
  // The dev shortcut is refused on a production server.
  expect((await state(room)).quest.dev).toBe(false);
  await quest(room, { action: 'dev-skip' }, 403);
  const skipped = await quest(room, { action: 'skip-bonus' });
  expect(skipped.quest).toMatchObject({ graduated: true, completedCount: 5, bonusSkipped: true, rank: 'Chaos Dispatcher' });
  expect(skipped.quest.missions[5].status).toBe('skipped');
  expect((await quest(room, { action: 'select', mission: 'm2' })).quest.selectedMissionId).toBe('m2');

  const controller = new AbortController();
  try {
    const next = await openPush('customer.status', filter, controller);
    const replay = await quest(room, { action: 'reset' });
    expect(replay.quest).toMatchObject({ completedCount: 0, activeMissionId: 'm1', selectedMissionId: 'm1', graduated: false });
    expect(replay.streams).toBe(1);
    expect(replay.score.coins).toBeGreaterThan(0);
    await quest(room, { action: 'drill', drill: 'summon-cooper' });
    expect((await next()).params?.data.kind).toBe('arrived');
    const reset = await action(room, 'reset');
    expect(reset.quest).toMatchObject({ completedCount: 0, bonusSkipped: false });
    expect(reset.score.coins).toBe(0);
  } finally {
    controller.abort();
  }
});

test('scoped events/list and look progress a quest, while sandbox mode pauses it', async () => {
  const room = 'quest-scoped';
  expect((await state(room)).quest.mode).toBe('quest');
  await quest(room, { action: 'select', mission: 'm6' }, 409);
  await quest(room, { action: 'skip-bonus' }, 409);
  await quest(room, { action: 'mode', mode: 'sandbox' });
  await quest(room, { action: 'drill', drill: 'summon-cooper' }, 409);
  await rpc('events/list', {}, room);
  await rpc('tools/call', { name: 'look', arguments: {} }, room);
  expect((await state(room)).quest.completedCount).toBe(0);
  await quest(room, { action: 'mode', mode: 'quest' });
  await rpc('events/list', {}, room);
  const result = await rpc('tools/call', { name: 'look', arguments: {} }, room);
  expect(result.result?.structuredContent).toMatchObject({
    room, endpoint: `${office.origin}/r/${room}/mcp`, event_filter: { room, subscription_key: expect.stringMatching(/^[0-9a-f]{64}$/) },
  });
  expect((await state(room)).quest).toMatchObject({ activeMissionId: 'm2', rank: 'App Pilot' });
  expect((await state('quest-other-room')).quest).toMatchObject({ activeMissionId: 'm1', rank: 'Mail Cadet' });
});

test('the copyable and documented script scopes room, customer, and jam variables', async () => {
  const values = new Map<string, string>();
  const tests: string[] = [];
  const scope = {
    get: (key: string) => values.get(key),
    set: (key: string, value: string) => values.set(key, value),
    unset: (key: string) => values.delete(key),
  };
  const execute = (name: string, result: object) => runInNewContext(afterResponseScript, { pm: {
    collectionVariables: scope, request: { method: 'tools/call', params: { name } }, response: { result },
    test: (title: string, verify: () => void) => { verify(); tests.push(title); }, expect,
  } });
  const room = 'quest-script';
  const endpoint = `${office.origin}/r/${room}/mcp`;
  const event_filter = { room, subscription_key: 'test-key' };
  execute('open_post_office', { structuredContent: { room, endpoint, event_filter } });
  expect(Object.fromEntries(values)).toEqual({
    office_room: room, office_endpoint: endpoint, office_filter_room: room, office_subscription_key: 'test-key',
  });
  execute('look', { content: [{ type: 'text', text: JSON.stringify({
    room, customers: [{ id: 'c1', item: 'parcel' }, { id: 'c2', item: 'postcard', mood: 'grumbling' }],
    stations: [{ id: 'scale', status: 'ready' }, { id: 'press-1', status: 'jammed' }],
  }) }] });
  expect(Object.fromEntries(values)).toMatchObject({
    office_customer_id: 'c2', office_item: 'postcard', office_jammed_station: 'press-1',
    office_endpoint: endpoint, office_subscription_key: 'test-key',
  });
  // The order's owner comes from process, not from look, so a later look can't point dispatch at someone else.
  execute('process', { structuredContent: { id: 'scale', status: 'processing', item: 'postcard', customerId: 'c1' } });
  expect(Object.fromEntries(values)).toMatchObject({ office_order_station: 'scale', office_order_customer_id: 'c1', office_customer_id: 'c2' });
  execute('look', { structuredContent: { room, endpoint, event_filter, customers: [], stations: [] } });
  for (const key of ['office_customer_id', 'office_item', 'office_jammed_station']) expect(values.has(key)).toBe(false);
  expect(Object.fromEntries(values)).toMatchObject({ office_order_station: 'scale', office_order_customer_id: 'c1' });
  expect(tests).toHaveLength(4);
  expect(await readFile(new URL('../README.md', import.meta.url), 'utf8')).toContain(afterResponseScript);
});
