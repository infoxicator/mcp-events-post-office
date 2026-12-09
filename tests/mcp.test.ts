import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request as nodeRequest } from 'node:http';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { EVENTS_EXTENSION, SERVER_INFO } from '../server/events';
import { startOffice } from '../server/index';
import { POST_OFFICE_RESOURCE, PROTOCOL_VERSION } from '../server/mcp';
import { EVENT_NAMES, type OfficeSnapshot } from '../server/office';

type RpcMessage = {
  id?: number;
  method?: string;
  // The protocol sends different result and notification shapes for each method.
  result?: Record<string, any>;
  params?: Record<string, any>;
  error?: { code: number; message: string; data?: Record<string, unknown> };
};

let office: Awaited<ReturnType<typeof startOffice>>;
let time = Date.now();
let sequence = 0;
const appHtml = '<!doctype html><title>Office</title><link href="./assets/app.css" rel="stylesheet">';

beforeAll(async () => {
  office = await startOffice({
    port: 0, production: true, html: async () => appHtml, now: () => time, allowLocalWebhooks: true,
  });
});
afterAll(async () => { await office?.close(); });

function requestWithHost(url: string, init: { method?: string; headers: HeadersInit; body?: string }) {
  const headers = new Headers(init.headers);
  if (!headers.has('Host')) return fetch(url, init);
  // Node's fetch replaces Host with the socket destination.
  return new Promise<Response>((resolve, reject) => {
    const request = nodeRequest(url, { method: init.method, headers: Object.fromEntries(headers) }, async response => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of response) chunks.push(Buffer.from(chunk));
        const status = response.statusCode!;
        resolve(new Response(status === 204 ? null : Buffer.concat(chunks), {
          status, headers: Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name, String(value)])),
        }));
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
    request.end(init.body);
  });
}

function send(method: string, params: Record<string, unknown> = {}, options: {
  room?: string; signal?: AbortSignal; headers?: Record<string, string | null>; legacy?: boolean; id?: number; meta?: object;
} = {}) {
  const { room, headers, signal, legacy, id = ++sequence, meta } = options;
  const requestHeaders = new Headers({
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    ...(!legacy && {
      'Mcp-Method': method,
      'Mcp-Protocol-Version': PROTOCOL_VERSION,
      ...(typeof params.name === 'string' ? { 'Mcp-Name': params.name } : {}),
    }),
  });
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value === null) requestHeaders.delete(name);
    else requestHeaders.set(name, value);
  }
  const url = office.origin + (room ? '/r/' + room : '') + '/mcp';
  const init = {
    method: 'POST', headers: requestHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0', id, method,
      params: legacy ? params : {
        ...params,
        _meta: meta ?? {
          'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientCapabilities': { extensions: { [EVENTS_EXTENSION]: {} } },
        },
      },
    }),
  };
  return requestHeaders.has('Host') ? requestWithHost(url, init) : fetch(url, { ...init, signal });
}
async function rpc(method: string, params?: Record<string, unknown>, options?: Parameters<typeof send>[2]) {
  const response = await send(method, params, options);
  const body = await response.text();
  const data = body.startsWith('event:') ? body.split('\n').find(line => line.startsWith('data: '))?.slice(6) : body;
  return JSON.parse(data ?? 'null') as RpcMessage;
}
async function state(room: string): Promise<OfficeSnapshot> {
  const response = await fetch(`${office.origin}/r/${room}/state`);
  expect(response.ok).toBe(true);
  return response.json();
}
async function act(room: string, action: string, body: object = {}) {
  const response = await fetch(`${office.origin}/r/${room}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  expect(response.ok).toBe(true);
  return response.json() as Promise<OfficeSnapshot>;
}
async function open(room: string) {
  const result = await rpc('tools/call', { name: 'open_post_office', arguments: { room } });
  expect(result.result?.isError).toBe(false);
  return result.result?.structuredContent as { room: string; event_filter: { room: string; subscription_key: string } };
}
const call = (room: string, name: string, args: object = {}) => rpc('tools/call', { name, arguments: args }, { room });
const poll = (room: string, name: string, extra: object = {}) => rpc('events/poll', { name, ...extra }, { room });
const wire = (room: string, after = 0) => fetch(`${office.origin}/r/${room}/log?after=${after}`).then(response => response.json());
async function stream(room: string, name: string, { cursor, id = 100 }: { cursor?: string; id?: number } = {}) {
  const abort = new AbortController();
  const response = await send('events/stream', { name, cursor, arguments: {}, heartbeatMs: 250 }, { room, signal: abort.signal, id });
  expect(response.headers.get('Content-Type')).toMatch(/^text\/event-stream/);
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  async function next() {
    while (!buffer.includes('\n\n')) {
      const read = await reader.read();
      if (read.done) throw new Error('The stream closed before the next notification.');
      buffer += decoder.decode(read.value, { stream: true });
    }
    const end = buffer.indexOf('\n\n');
    const line = buffer.slice(0, end).split('\n').find(line => line.startsWith('data: '));
    buffer = buffer.slice(end + 2);
    return JSON.parse(line!.slice(6)) as RpcMessage;
  }
  return { next, close: () => abort.abort() };
}

test('discovery and legacy initialization advertise the office and the Events extension', async () => {
  const discover = await rpc('server/discover', {}, { headers: { 'Mcp-Method': 'server/discover' } });
  expect(discover.result).toMatchObject({
    supportedVersions: [PROTOCOL_VERSION],
    capabilities: { events: {}, tools: {}, resources: {}, extensions: { [EVENTS_EXTENSION]: {} } },
    instructions: expect.stringContaining('subscribe to customer.status, station.status, and office.incident'),
    resultType: 'complete', cacheScope: 'private', ttlMs: 0,
    _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
  });
  const legacy = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'Legacy test', version: '1' },
  }, { legacy: true, room: 'legacy-stamp' });
  expect(legacy.result).toMatchObject({
    protocolVersion: '2025-11-25', serverInfo: { name: 'Postman Space Post Office' }, capabilities: { events: {} },
  });
  expect(legacy.result).not.toHaveProperty('resultType');
  expect((await rpc('events/list', {}, { legacy: true, room: 'legacy-stamp' })).result?.events.map((event: { name: string }) => event.name))
    .toEqual(EVENT_NAMES);
  const bootstrap = await rpc('server/discover', {}, { legacy: true });
  expect(bootstrap.result?.supportedVersions).toEqual([PROTOCOL_VERSION]);
});

test('proxy hosts get matching tool addresses and widget CSP with sandbox CORS', async () => {
  const room = 'proxy-port';
  const sandbox = 'https://widget.web-sandbox.oaiusercontent.com';
  const scope = '/r/' + room;
  for (const [headers, expected] of [
    [{ 'X-Forwarded-Proto': 'https, http', 'X-Forwarded-Host': 'office.example.com, internal:80' }, 'https://office.example.com'],
    [{ 'X-Forwarded-Proto': 'https', Host: 'preview.example.com' }, 'https://preview.example.com'],
  ] as const) {
    const originHeaders = { ...headers, Origin: sandbox };
    const openResult = await rpc('tools/call', { name: 'open_post_office' }, { room, headers: originHeaders });
    expect(openResult.result).toMatchObject({
      structuredContent: { room, url: expected + scope, endpoint: expected + scope + '/mcp' },
      _meta: { origin: expected },
    });
    const resource = await rpc('resources/read', { uri: POST_OFFICE_RESOURCE }, { room, headers: { ...originHeaders, 'Mcp-Name': POST_OFFICE_RESOURCE } });
    expect(resource.result?.contents[0]).toMatchObject({
      text: expect.stringContaining(expected + '/mcp/assets/app.css'),
      _meta: {
        ui: { csp: { connectDomains: [expected], resourceDomains: [expected] } },
        'openai/widgetCSP': { connect_domains: [expected], resource_domains: [expected] },
      },
    });
    for (const path of ['/mcp', scope + '/mcp', scope + '/state', scope + '/log', scope + '/trigger', '/mcp/assets/app.css']) {
      const preflight = await requestWithHost(office.origin + path, { method: 'OPTIONS', headers: {
        ...originHeaders, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,mcp-method',
      } });
      expect(preflight.status, path).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Mcp-Method');
    }
    for (const source of [sandbox, 'null', 'http://127.0.0.1:5279']) {
      const response = await requestWithHost(office.origin + scope + '/state', { headers: { ...headers, Origin: source } });
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(await response.json()).toMatchObject({ room });
    }
  }
  const local = await fetch(office.origin + scope + '/log', { headers: { Origin: 'null' } });
  expect(local.status).toBe(200);
  expect(local.headers.get('Access-Control-Allow-Origin')).toBe('*');
  const invalid = await requestWithHost(office.origin + scope + '/state', { headers: { Host: 'untrusted.example' } });
  expect(invalid.status).toBe(403);
});

test('the listening interface and explicit origin determine direct deployment URLs', async () => {
  for (const publicOrigin of [undefined, 'https://canonical.example.com']) {
    const app = await startOffice({ host: '0.0.0.0', port: 0, production: true, fallbackOrigin: 'https://project.vercel.app', publicOrigin });
    try {
      const address = app.http.address();
      if (!address || typeof address === 'string') throw new Error('The deployment has no port.');
      const response = await requestWithHost(`http://127.0.0.1:${address.port}/mcp`, {
        method: 'POST',
        headers: { Host: 'custom.vercel.example', Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'open_post_office', arguments: { room: 'custom-host' } } }),
      });
      const body = await response.text();
      const data = body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body;
      expect(JSON.parse(data).result?.structuredContent?.url).toBe(`${publicOrigin ?? 'https://custom.vercel.example'}/r/custom-host`);
    } finally {
      await app.close();
    }
  }
});

test('events/list advertises all three room schemas and webhook filter requirements', async () => {
  const room = 'catalog-orbit';
  const listed = await rpc('events/list', { cursor: null }, { room });
  const stringProp = { type: 'string' };
  expect(listed.result).toMatchObject({
    resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
  });
  expect(listed.result?.events.map((event: { name: string }) => event.name)).toEqual(EVENT_NAMES);
  expect(listed.result?.events.map((event: { payloadSchema: unknown }) => event.payloadSchema)).toEqual([
    { type: 'object', properties: {
      kind: { type: 'string', enum: ['arrived', 'grumbling', 'left'] },
      customer_id: stringProp, name: stringProp, item: stringProp, patience_s: { type: 'integer' },
    } },
    { type: 'object', properties: {
      station: { type: 'string', enum: ['scale', 'press-1', 'press-2', 'chute'] }, item: stringProp,
      state: { type: 'string', enum: ['ready', 'jammed'] },
      customer_id: { type: ['string', 'null'], description: expect.any(String) },
    } },
    { type: 'object', properties: { kind: stringProp, text: stringProp } },
  ]);
  const global = await rpc('events/list');
  for (let i = 0; i < EVENT_NAMES.length; i++) {
    expect(listed.result?.events[i]).toMatchObject({
      delivery: ['poll', 'push', 'webhook'], inputSchema: { type: 'object', additionalProperties: false },
    });
    expect(listed.result?.events[i].inputSchema).not.toHaveProperty('required');
    expect(global.result?.events[i].inputSchema.required).toEqual(['room', 'subscription_key']);
  }
  expect((await wire(room)).entries).toMatchObject([
    { direction: 'in', method: 'events/list', quiet: false, payload: {} },
  ]);
});

test('modern routing validates HTTP headers, envelope, JSON-RPC method, and event inputs', async () => {
  const room = 'protocol-envelope';
  const name = 'station.status';
  const cases: { method: string; params: Record<string, unknown>; headers?: Record<string, string | null>; meta?: object; status: number; code: number }[] = [
    { method: 'events/list', params: {}, headers: { 'Mcp-Protocol-Version': null }, status: 400, code: -32020 },
    { method: 'events/list', params: {}, headers: { 'Mcp-Method': null }, status: 400, code: -32020 },
    { method: 'events/list', params: {}, headers: { 'Mcp-Method': 'tools/list' }, status: 400, code: -32020 },
    { method: 'events/poll', params: { name }, headers: { 'Mcp-Name': null }, status: 400, code: -32020 },
    { method: 'events/poll', params: { name }, headers: { 'Mcp-Name': 'wrong' }, status: 400, code: -32020 },
    { method: 'tools/call', params: { name: 'look' }, headers: { 'Mcp-Name': 'clear' }, status: 400, code: -32020 },
    { method: 'events/list', params: {}, meta: {}, status: 400, code: -32602 },
    { method: 'events/list', params: {}, meta: {
      'io.modelcontextprotocol/protocolVersion': '2025-11-25', 'io.modelcontextprotocol/clientCapabilities': {},
    }, status: 400, code: -32020 },
    { method: 'events/poll', params: {}, status: 400, code: -32602 },
    { method: 'events/poll', params: { name, maxEvents: 0 }, status: 400, code: -32602 },
    { method: 'events/poll', params: { name, maxAgeMs: -1 }, status: 400, code: -32602 },
    { method: 'events/poll', params: { name: 'unknown.event' }, status: 200, code: -32023 },
  ];
  for (const { method, params, headers, meta, status, code } of cases) {
    const response = await send(method, params, { room, headers, meta, id: 700 });
    expect(response.status, method).toBe(status);
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', id: 700, error: { code } });
  }
  const encoded = '=?base64?' + Buffer.from(name).toString('base64') + '?=';
  expect((await rpc('events/poll', { name }, { room, headers: { 'Mcp-Name': encoded } })).result?.events).toEqual([]);
  expect((await rpc('unknown/method', {}, { room })).error?.code).toBe(-32601);
  const response = await fetch(`${office.origin}/r/${room}/mcp`, { method: 'POST', body: '{invalid' });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ id: null, error: { code: -32700 } });
});

test('the SDK lists and reads the MCP App and scopes tools to the room endpoint', async () => {
  const client = new Client({ name: 'Post Office integration tests', version: '1.0.0' }, {
    versionNegotiation: { mode: { pin: PROTOCOL_VERSION } },
  });
  const transport = new StreamableHTTPClientTransport(new URL('/r/sdk-postcard/mcp', office.origin));
  await client.connect(transport);
  try {
    expect(client.getProtocolEra()).toBe('modern');
    const tools = await client.listTools();
    expect(tools.tools.map(tool => tool.name)).toEqual(['open_post_office', 'look', 'process', 'dispatch', 'clear', 'say']);
    expect(tools.tools[0]._meta?.ui).toMatchObject({ resourceUri: POST_OFFICE_RESOURCE });
    const resources = await client.listResources();
    expect(resources.resources).toEqual(expect.arrayContaining([
      expect.objectContaining({ uri: POST_OFFICE_RESOURCE, mimeType: RESOURCE_MIME_TYPE }),
    ]));
    const read = await client.readResource({ uri: POST_OFFICE_RESOURCE });
    expect(read.contents[0]).toMatchObject({
      uri: POST_OFFICE_RESOURCE, mimeType: RESOURCE_MIME_TYPE,
      text: expect.stringContaining(office.origin + '/mcp/assets/app.css'),
      _meta: { ui: { csp: { connectDomains: [office.origin], resourceDomains: [office.origin] } } },
    });
    const result = await client.callTool({ name: 'open_post_office', arguments: { room: 'another-room' } });
    expect(result.structuredContent).toMatchObject({
      room: 'sdk-postcard', endpoint: office.origin + '/r/sdk-postcard/mcp',
      url: office.origin + '/r/sdk-postcard', events: EVENT_NAMES, open: false,
      event_filter: { room: 'sdk-postcard', subscription_key: expect.stringMatching(/^[a-f0-9]{64}$/) },
    });
    expect(result.isError).toBe(false);
    const look = await client.callTool({ name: 'look', arguments: {} });
    expect(look.structuredContent).toMatchObject({ room: 'sdk-postcard', open: true });
    await open('root-active-office');
    const rootLook = await rpc('tools/call', { name: 'look', arguments: {} });
    expect(rootLook.result?.structuredContent).toMatchObject({ room: 'root-active-office', open: true });
  } finally {
    await client.close();
  }
});

test('all counter tools return modern results and log the call and domain outcome', async () => {
  const room = 'counter-tools';
  const list = await rpc('tools/list', {}, { room });
  expect(list.result).toMatchObject({
    resultType: 'complete', ttlMs: 0, cacheScope: 'private',
    _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
  });
  expect(list.result?.tools.map((tool: { name: string; inputSchema: { required?: string[] } }) =>
    [tool.name, tool.inputSchema.required ?? []])).toEqual([
    ['open_post_office', []], ['look', []], ['process', ['item']], ['dispatch', ['customer_id']],
    ['clear', ['station']], ['say', ['text']],
  ]);
  const success = async (name: string, args = {}) => {
    const reply = await call(room, name, args);
    expect(reply.result).toMatchObject({
      resultType: 'complete', isError: false, content: [{ type: 'text', text: expect.any(String) }],
      _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
    });
    return reply.result?.structuredContent;
  };
  const failure = async (name: string, args: object, text: string) => {
    expect((await call(room, name, args)).result).toMatchObject({
      resultType: 'complete', isError: true, content: [{ type: 'text', text: expect.stringContaining(text) }],
    });
  };
  expect(await state(room)).toMatchObject({ open: false });
  expect(await success('look')).toMatchObject({
    open: true, night: null, raining: false, stats: { dispatched: 0, coins: 0 },
    customers: [], stations: expect.any(Array), pile: 0, moths: false, menu: expect.any(Array), heard: [],
  });
  const opened = await success('open_post_office', { room: 'ignored-because-scoped' });
  expect(opened).toMatchObject({ room, events: EVENT_NAMES, event_filter: { room } });
  await failure('process', { item: 'unknown' }, 'Unknown mail item');
  await failure('dispatch', { customer_id: 'missing' }, 'is not waiting');
  await failure('clear', { station: 'missing' }, 'Unknown station');
  await failure('clear', { station: 'scale' }, 'already clear');
  await failure('say', { text: '' }, 'Say something');
  await failure('say', { text: 'Hello', customer_id: 'missing' }, 'is not waiting');
  await failure('say', { text: 'Hello', customer_id: '' }, 'is not waiting');
  const { customers: [customer] } = await act(room, 'bell');
  await failure('dispatch', { customer_id: customer.id }, 'No ready');
  expect(await success('say', { text: 'Welcome!' })).toMatchObject({ text: 'Welcome!', soothed: false });
  expect(await success('say', { text: 'Your order is on its way.', customer_id: customer.id })).toMatchObject({
    customerId: customer.id, soothed: true,
  });
  expect(await success('look')).toMatchObject({
    customers: [{ patienceSeconds: 165 }],
    heard: [{ text: 'Your order is on its way.' }, { text: 'Welcome!' }],
  });
  expect(await success('process', { item: customer.item })).toMatchObject({ id: 'scale', status: 'processing' });
  await failure('process', { item: customer.item }, 'No free scale');
  time += 8_000;
  expect(await success('dispatch', { customer_id: customer.id })).toMatchObject({
    item: customer.item, station: 'scale', tip: 5, score: { dispatched: 1, coins: 5 },
  });
  expect((await state(room)).stations[0]).toMatchObject({ id: 'scale', status: 'idle' });
  await success('process', { item: 'airmail' });
  expect(await success('clear', { station: 'press-1' })).toMatchObject({ station: 'press-1', deadLettered: 1 });
  const log = await wire(room);
  expect(log.entries.filter((entry: { method: string }) => entry.method === 'tools/call')).toEqual(expect.arrayContaining(
    ['look', 'process', 'dispatch', 'clear', 'say', 'open_post_office'].map(name =>
      expect.objectContaining({ direction: 'in', quiet: false, payload: { name, arguments: expect.any(Object) } })),
  ));
  expect(log.entries.filter((entry: { method: string }) => entry.method === 'tools/call result')).toEqual(expect.arrayContaining(
    ['look', 'process', 'dispatch', 'clear', 'say', 'open_post_office'].map(name =>
      expect.objectContaining({ direction: 'out', quiet: false, payload: { name, text: expect.any(String) } })),
  ));
  expect(log.entries.filter((entry: { payload?: { isError?: boolean } }) => entry.payload?.isError)).toHaveLength(9);
  expect(JSON.stringify(log)).not.toContain(opened.event_filter.subscription_key);
  expect((await wire(room, log.cursor - 1)).entries).toEqual(log.entries.slice(-1));
  await failure('process', {}, 'item');
  await failure('unknown-tool', {}, 'unknown-tool');
  expect((await rpc('tools/call', { name: 'open_post_office', arguments: { room: 'Invalid room' } })).result?.isError).toBe(true);
  office.registry.get(room).expiresAt = time;
  await failure('look', {}, 'expired');
});

test('SSE sends active, replay, live events and heartbeats and cleans up on disconnect', async () => {
  const room = 'push-parcel';
  const name = 'office.incident';
  const bootstrap = await rpc('events/poll', { name, arguments: {}, cursor: null }, { room });
  await act(room, 'happening', { type: 'flicker' });
  const push = await stream(room, name, { cursor: bootstrap.result?.cursor });
  try {
    const active = await push.next();
    expect(active).toMatchObject({
      method: 'notifications/events/active',
      params: { truncated: false, heartbeatMs: 1_000, _meta: { 'io.modelcontextprotocol/subscriptionId': 100 } },
    });
    const replay = await push.next();
    expect(replay).toMatchObject({
      method: 'notifications/events/event',
      params: { name, eventId: expect.any(String), timestamp: expect.any(String), data: { kind: 'flicker' } },
    });
    await act(room, 'happening', { type: 'rain' });
    const live = await push.next();
    expect(live).toMatchObject({ method: 'notifications/events/event', params: { data: { kind: 'rain' } } });
    expect(await push.next()).toMatchObject({
      method: 'notifications/events/heartbeat',
      params: { cursor: live.params?.cursor, _meta: { 'io.modelcontextprotocol/subscriptionId': 100 } },
    });
    expect((await state(room)).streams).toBe(1);
  } finally {
    push.close();
  }
  await vi.waitFor(async () => { expect((await state(room)).streams).toBe(0); });
  const methods = (await wire(room)).entries;
  expect(methods).toEqual(expect.arrayContaining([
    expect.objectContaining({ direction: 'in', method: 'events/stream', quiet: false,
      payload: { name, stream: 1, cursor: bootstrap.result?.cursor, heartbeatMs: 1_000 } }),
    expect.objectContaining({ direction: 'out', method: 'notifications/events/active', quiet: false,
      payload: { stream: 1, cursor: bootstrap.result?.cursor, truncated: false, heartbeatMs: 1_000 } }),
    expect.objectContaining({ direction: 'out', method: 'notifications/events/event', quiet: false,
      payload: expect.objectContaining({ stream: 1, name, data: { kind: 'rain', text: expect.any(String) } }) }),
    expect.objectContaining({ direction: 'out', method: 'notifications/events/heartbeat', quiet: true,
      payload: { stream: 1, cursor: expect.stringMatching(/:2$/) } }),
    expect.objectContaining({ direction: 'in', method: 'events/stream closed', quiet: false, payload: { stream: 1, name } }),
  ]));
});

test('polling filters and pages events by cursor and rejects mismatched routing', async () => {
  const room = 'poll-mail';
  const { event_filter } = await open(room);
  const filter = { name: 'office.incident', arguments: event_filter };
  const initial = await rpc('events/poll', { ...filter, cursor: null, maxEvents: null, maxAgeMs: null });
  expect(initial.result).toMatchObject({
    events: [], truncated: false, cursor: expect.stringMatching(/^[a-f0-9]{8}:0$/), hasMore: false,
    resultType: 'complete', nextPollMs: 3_000, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
  });
  await act(room, 'happening', { type: 'goose' });
  await act(room, 'happening', { type: 'rain' });
  const page = await rpc('events/poll', { ...filter, cursor: initial.result?.cursor, maxEvents: 1 });
  expect(page.result).toMatchObject({ events: [{ data: { kind: 'goose' } }], hasMore: true, nextPollMs: 3_000 });
  expect(page.result?.events[0]).not.toHaveProperty('cursor');
  const next = await rpc('events/poll', { ...filter, cursor: page.result?.cursor });
  expect(next.result).toMatchObject({ events: [{ data: { kind: 'rain' } }], hasMore: false });
  const { entries } = await wire(room);
  expect(entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ direction: 'in', method: 'events/poll', quiet: true, payload: { name: filter.name, cursor: null } }),
    expect.objectContaining({ direction: 'in', method: 'events/poll', quiet: false, payload: { name: filter.name, cursor: initial.result?.cursor } }),
    expect.objectContaining({ direction: 'out', method: 'events/poll result', quiet: true,
      payload: { name: filter.name, cursor: initial.result?.cursor, events: [], truncated: false } }),
    expect.objectContaining({ direction: 'out', method: 'events/poll result', quiet: false,
      payload: { name: filter.name, cursor: page.result?.cursor, events: page.result?.events, truncated: false } }),
  ]));
  for (const cursor of ['unknown', initial.result?.cursor.replace(/:0$/, ':999')]) {
    expect((await rpc('events/poll', { ...filter, cursor })).result).toMatchObject({
      events: [{ data: { kind: 'goose' } }, { data: { kind: 'rain' } }], truncated: true,
    });
  }
  time += 1_000;
  expect((await rpc('events/poll', { ...filter, cursor: initial.result?.cursor, maxAgeMs: 1 })).result).toMatchObject({
    events: [], truncated: true, cursor: next.result?.cursor,
  });
  expect((await rpc('events/poll', filter, { headers: { 'Mcp-Name': 'wrong.event' } })).error?.code).toBe(-32020);
  expect((await rpc('events/poll', { ...filter, arguments: {} })).error?.code).toBe(-32024);
  expect((await rpc('events/poll', filter, { room: 'different-room' })).error?.code).toBe(-32024);
});

test('all mapped customer, timer, and street payloads agree across poll and push replay', async () => {
  const room = 'event-payloads';
  const sim = office.registry.get(room);
  expect((await act(room, 'bell')).customers).toEqual([]);
  expect(sim.deliveryHistory('office.incident')).toEqual([]);
  const before = await Promise.all(EVENT_NAMES.map(name => poll(room, name)));
  const { customers: [customer] } = await act(room, 'bell');
  expect(customer.item).toBe('postcard');
  sim.addClerk();
  sim.process('postcard');
  sim.process('airmail');
  time += 8_000;
  await act(room, 'happening', { type: 'goose' });
  await act(room, 'happening', { type: 'goose' });
  time += 37_000;
  sim.clear('press-1');
  for (let i = 0; i < 2; i++) {
    sim.process('postcard');
    sim.clear('scale');
  }
  await act(room, 'happening', { type: 'rush' });
  expect((await act(room, 'happening', { type: 'rain' })).rain).toBe(true);
  expect((await act(room, 'happening', { type: 'rain' })).rain).toBe(false);
  await act(room, 'happening', { type: 'flicker' });
  time += 120_000;
  sim.tick();
  await act(room, 'reset');
  const pages = await Promise.all(EVENT_NAMES.map((name, i) => poll(room, name, { cursor: before[i].result?.cursor })));
  const [customers, timers, street] = pages.map(page => page.result?.events.map((event: { data: unknown }) => event.data));
  expect(customers?.filter((event: { customer_id: string }) => event.customer_id === customer.id)).toEqual([
    { kind: 'arrived', customer_id: customer.id, name: customer.name, item: 'postcard', patience_s: 150, about: expect.any(String) },
    { kind: 'grumbling', customer_id: customer.id, name: customer.name, item: 'postcard', patience_s: 40 },
    { kind: 'left', customer_id: customer.id, name: customer.name, item: 'postcard' },
  ]);
  expect(timers).toEqual([
    // customer_id names whose order it is, or null when nobody waiting ordered that item.
    { state: 'ready', station: 'scale', item: 'postcard', customer_id: customer.id },
    { state: 'ready', station: 'press-1', item: 'airmail', customer_id: null },
    { state: 'jammed', station: 'press-1', item: 'airmail', customer_id: null },
  ]);
  expect(street).toEqual([
    { kind: 'goose', text: expect.stringContaining('stole the postcard') },
    { kind: 'goose', text: expect.stringContaining('waddled across') },
    { kind: 'moths', text: expect.stringContaining('Space moths') },
    { kind: 'rush', text: expect.stringContaining('brought new customers') },
    { kind: 'rain', text: expect.stringContaining('streaked') },
    { kind: 'rain', text: expect.stringContaining('passed') },
    { kind: 'flicker', text: expect.stringContaining('flickered') },
    { kind: 'fresh_shift', text: expect.stringContaining('fresh postal shift') },
  ]);
  for (const [index, name] of EVENT_NAMES.entries()) {
    const expected = pages[index].result?.events;
    const initial = before[index].result?.cursor;
    const push = await stream(room, name, { cursor: initial, id: 810 + index });
    try {
      expect(await push.next()).toMatchObject({
        method: 'notifications/events/active', params: { cursor: initial, truncated: false },
      });
      for (let offset = 0; offset < expected.length; offset++) {
        expect(await push.next()).toMatchObject({
          method: 'notifications/events/event',
          params: {
            ...expected[offset],
            eventId: expect.stringMatching(/^ev-[a-f0-9]{8}-\d+$/),
            timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
            cursor: initial.replace(/:0$/, ':' + (offset + 1)),
            _meta: { 'io.modelcontextprotocol/subscriptionId': 810 + index },
          },
        });
      }
      expect(pages[index].result?.cursor).toBe(initial.replace(/:0$/, ':' + expected.length));
    } finally {
      push.close();
    }
  }
});

test('push resumes after disconnect and emits one closing event before unwatched standby', async () => {
  const room = 'closing-push';
  const name = 'office.incident';
  const first = await stream(room, name);
  const initial = (await first.next()).params?.cursor;
  first.close();
  await vi.waitFor(() => expect(office.registry.get(room).streams).toBe(0));
  await act(room, 'happening', { type: 'rain' });
  const second = await stream(room, name, { cursor: initial });
  try {
    expect(await second.next()).toMatchObject({ method: 'notifications/events/active', params: { cursor: initial } });
    expect(await second.next()).toMatchObject({ method: 'notifications/events/event', params: { data: { kind: 'rain' } } });
    time += 1_800_000;
    office.registry.get(room).tick();
    const events = await poll(room, name, { cursor: initial });
    const closing = events.result?.events.filter((event: { data: { kind: string } }) => event.data.kind === 'closing');
    expect(closing).toHaveLength(1);
    for (let i = 0; i < events.result?.events.length - 1; i++) {
      expect(await second.next()).toMatchObject({ method: 'notifications/events/event', params: events.result?.events[i + 1] });
    }
    expect((await call(room, 'look')).result?.structuredContent).toMatchObject({
      night: 'unwatched', open: false, customers: [],
    });
    expect(await state(room)).toMatchObject({ night: null, open: true, streams: 1 });
  } finally {
    second.close();
  }
});

test('poll keeps the newest 200 occurrences per channel and reports retention gaps', async () => {
  const room = 'retained-cursors';
  const sim = office.registry.get(room);
  const before = await poll(room, 'office.incident');
  for (let i = 0; i < 205; i++) sim.happening('goose');
  sim.arrive();
  const replay = await poll(room, 'office.incident', { cursor: before.result?.cursor });
  expect(replay.result).toMatchObject({ truncated: true, hasMore: false, cursor: `${sim.instance}:205` });
  expect(replay.result?.events).toHaveLength(200);
  expect(replay.result?.events[0]).toMatchObject({ eventId: `ev-${sim.instance}-6` });
  expect((await poll(room, 'customer.status')).result?.cursor).toBe(`${sim.instance}:1`);
});

test('room expiry sends closing, stream termination, and completion in order', async () => {
  const room = 'expiry-stream';
  const name = 'office.incident';
  const push = await stream(room, name, { id: 920 });
  try {
    expect(await push.next()).toMatchObject({ method: 'notifications/events/active' });
    const sim = office.registry.get(room);
    sim.expiresAt = time + 1;
    time++;
    expect(await push.next()).toMatchObject({
      method: 'notifications/events/event', params: { name, data: { kind: 'closing' } },
    });
    expect(await push.next()).toMatchObject({
      method: 'notifications/events/terminated', params: { error: { code: -32024 } },
    });
    expect(await push.next()).toMatchObject({
      id: 920, result: { resultType: 'complete', _meta: { 'io.modelcontextprotocol/subscriptionId': 920 } },
    });
    expect((await wire(room)).entries.slice(-3)).toMatchObject([
      { method: 'notifications/events/event', payload: { stream: 1, data: { kind: 'closing' } } },
      { method: 'notifications/events/terminated', quiet: false, payload: { stream: 1, error: { code: -32024 } } },
      { method: 'events/stream closed', quiet: false, payload: { name, stream: 1 } },
    ]);
  } finally {
    push.close();
  }
});

test('SEP-3415 webhooks verify signatures, refresh the same subscription and keep a clerk present', async () => {
  const room = 'webhook-express';
  const name = 'office.incident';
  const key = randomBytes(32);
  const secret = 'whsec_' + key.toString('base64');
  const messages: { body: Record<string, unknown>; subscription?: string; valid: boolean }[] = [];
  const callback = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString('utf8');
    const { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': signature, 'x-mcp-subscription-id': subscription } = req.headers;
    const body = JSON.parse(raw);
    const valid = (body.type === 'verification' || id === body.eventId)
      && signature === 'v1,' + createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`).digest('base64');
    messages.push({ body, valid, subscription: typeof subscription === 'string' ? subscription : undefined });
    if (body.data?.kind === 'flicker') res.statusCode = 410;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body.type === 'verification' ? { challenge: body.challenge } : {}));
  });
  callback.listen(0, '127.0.0.1');
  await once(callback, 'listening');
  try {
    const address = callback.address();
    if (!address || typeof address === 'string') throw new Error('The webhook callback has no port.');
    const url = `http://127.0.0.1:${address.port}/hooks/office`;
    const { event_filter } = await open(room);
    const filter = { name, arguments: event_filter };
    const boot = office.registry.get(room).instance;
    await act(room, 'happening', { type: 'goose' });
    const subscribe = { ...filter, cursor: `${boot}:0`, delivery: { mode: 'webhook', url, secret } };
    const first = await rpc('events/subscribe', subscribe);
    expect(first.result).toMatchObject({ resultType: 'complete', id: expect.any(String), cursor: `${boot}:0`, refreshBefore: expect.any(String) });
    expect(messages[0]).toEqual({
      body: { type: 'verification', challenge: expect.any(String) }, subscription: first.result?.id, valid: true,
    });
    await vi.waitFor(() => expect(messages[1]).toMatchObject({
      body: { name, data: { kind: 'goose' }, cursor: `${boot}:1` }, subscription: first.result?.id, valid: true,
    }));
    expect((await rpc('events/subscribe', { name, delivery: subscribe.delivery }, { room })).result?.id).toBe(first.result?.id);
    time += 31_000;
    expect(await state(room)).toMatchObject({
      open: true, clerks: 1, subscriptions: expect.arrayContaining([expect.objectContaining({ name, webhooks: 1, pushed: 1 })]),
    });
    await act(room, 'happening', { type: 'rain' });
    await vi.waitFor(() => {
      expect(messages).toHaveLength(3);
      expect(messages[2]).toMatchObject({
        body: { name, data: { kind: 'rain' }, eventId: expect.any(String), cursor: expect.any(String) },
        subscription: first.result?.id, valid: true,
      });
    });
    await act(room, 'happening', { type: 'flicker' });
    await vi.waitFor(async () => {
      expect(messages).toHaveLength(4);
      expect(messages[3]).toMatchObject({ body: { data: { kind: 'flicker' } }, valid: true });
      expect((await wire(room)).entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ method: 'events/subscribe', direction: 'in', payload: { name, cursor: `${boot}:0` } }),
        expect.objectContaining({ method: 'events/subscribe result', direction: 'out', payload: expect.objectContaining({ id: first.result?.id }) }),
        expect.objectContaining({ method: 'webhook', direction: 'out', payload: { name, phase: 'verification' } }),
        expect.objectContaining({ method: 'webhook', direction: 'out', payload: { ...messages[2].body, name, phase: 'delivered' } }),
        expect.objectContaining({ method: 'webhook', direction: 'out', payload: { ...messages[3].body, name, phase: 'declined' } }),
      ]));
    });
    expect((await rpc('events/unsubscribe', { name, delivery: { url } }, { room })).result?.resultType).toBe('complete');
    expect((await state(room)).open).toBe(false);
    expect((await rpc('events/unsubscribe', { ...filter, delivery: { url } })).error?.code).toBe(-32023);
    expect((await wire(room)).entries.slice(-4)).toMatchObject([
      { method: 'events/unsubscribe', direction: 'in', payload: { name } },
      { method: 'events/unsubscribe result', direction: 'out', payload: { resultType: 'complete' } },
      { method: 'events/unsubscribe', direction: 'in', payload: { name } },
      { method: 'events/unsubscribe result', direction: 'out', payload: { isError: true, code: -32023 } },
    ]);
    expect((await wire(room)).entries.map((entry: unknown) => JSON.stringify(entry)).join('')).not.toContain(secret);
  } finally {
    await new Promise<void>(resolve => callback.close(() => resolve()));
  }
});

test('legacy MCP lists, verifies, delivers, and unsubscribes signed webhooks for all three channels', async () => {
  const room = 'work-webhook';
  const key = randomBytes(32);
  const secret = 'whsec_' + key.toString('base64');
  const signed: { body: Record<string, unknown>; valid: boolean }[] = [];
  const receiver = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString('utf8');
    const { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': signature } = req.headers;
    const body = JSON.parse(raw);
    const valid = (body.type === 'verification' || id === body.eventId)
      && signature === 'v1,' + createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`).digest('base64');
    signed.push({ body, valid });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body.type === 'verification' ? { challenge: body.challenge } : {}));
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  try {
    const address = receiver.address();
    if (!address || typeof address === 'string') throw new Error('The receiver has no port.');
    const url = `http://127.0.0.1:${address.port}/legacy`;
    const legacy = { legacy: true, headers: { 'Mcp-Protocol-Version': '2025-11-25' } };
    const initialized = await rpc('initialize', {
      protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'ChatGPT Work test', version: '1' },
    }, { legacy: true });
    expect(initialized.result?.capabilities.events).toEqual({});
    expect((await rpc('events/list', {}, legacy)).result?.events)
      .toMatchObject(EVENT_NAMES.map(name => ({ name, delivery: ['webhook'] })));
    const opened = await rpc('tools/call', { name: 'open_post_office', arguments: { room } }, legacy);
    const { event_filter } = opened.result?.structuredContent;
    const [customer, timer, street] = EVENT_NAMES;
    const delivery = { mode: 'webhook', url, secret };
    for (const [index, name] of EVENT_NAMES.entries()) {
      const options = index === 0 ? legacy : { room, legacy: true };
      const args = index === 0 ? { arguments: event_filter } : {};
      expect((await rpc('events/subscribe', { name, ...args, delivery }, options)).result)
        .toMatchObject({ id: expect.any(String), refreshBefore: expect.any(String) });
      expect(signed[index]).toEqual({ body: { type: 'verification', challenge: expect.any(String) }, valid: true });
    }

    expect(await state(room)).toMatchObject({ open: true, clerks: 1, streams: 0 });
    expect((await state(room)).subscriptions).toMatchObject(EVENT_NAMES.map(name => ({ name, webhooks: 1, pushed: 0 })));
    await act(room, 'trigger', { event: customer, kind: 'arrived' });
    await act(room, 'trigger', { event: timer, kind: 'ready' });
    await act(room, 'trigger', { event: street, kind: 'moths' });
    await vi.waitFor(async () => {
      expect(signed.slice(3)).toEqual(expect.arrayContaining([
        { body: expect.objectContaining({ name: customer, data: expect.objectContaining({ kind: 'arrived' }) }), valid: true },
        { body: expect.objectContaining({ name: timer, data: expect.objectContaining({ state: 'ready' }) }), valid: true },
        { body: expect.objectContaining({ name: street, data: expect.objectContaining({ kind: 'moths' }) }), valid: true },
      ]));
      expect((await state(room)).subscriptions).toMatchObject(EVENT_NAMES.map(name => ({ name, webhooks: 1, pushed: 1 })));
      const log = await wire(room);
      for (const name of EVENT_NAMES) {
        expect(log.entries).toContainEqual(expect.objectContaining({
          method: 'webhook', payload: expect.objectContaining({ name, phase: 'delivered', eventId: expect.any(String) }),
        }));
      }
    });
    for (const [index, name] of EVENT_NAMES.entries()) {
      const options = index === 0 ? { legacy: true } : { ...legacy, room };
      const args = index === 0 ? { arguments: event_filter } : {};
      expect((await rpc('events/unsubscribe', { name, ...args, delivery: { mode: 'webhook', url } }, options)).result).toEqual({});
      expect((await state(room)).open).toBe(index < 2);
    }
    expect((await state(room)).subscriptions).toMatchObject(EVENT_NAMES.map(name => ({ name, webhooks: 0, pushed: 1 })));
  } finally {
    await new Promise<void>(resolve => receiver.close(() => resolve()));
  }
});

test('room triggers publish real customer, timer, and street occurrences to push, poll, and the wire', async () => {
  const room = 'trigger-orbit';
  const [customer, timer, street] = EVENT_NAMES;
  const triggers = [
    { event: customer, kinds: ['arrived', 'grumbling', 'left'] },
    { event: timer, kinds: ['ready', 'jammed'] },
    { event: street, kinds: ['goose', 'rush', 'rain', 'flicker', 'moths'] },
  ];
  for (const { event, kinds } of triggers) {
    const cursor = (await poll(room, event)).result?.cursor;
    const logCursor = (await wire(room)).cursor;
    const push = await stream(room, event);
    try {
      expect((await push.next()).method).toBe('notifications/events/active');
      const delivered: string[] = [];
      for (const kind of kinds) {
        const view = await act(room, 'trigger', { event, kind });
        const frame = await push.next();
        const data = event === timer ? { state: kind } : { kind };
        expect(frame).toMatchObject({ method: 'notifications/events/event', params: { name: event, data } });
        expect(view.events).toContainEqual(expect.objectContaining({ id: frame.params?.eventId, name: event, data: expect.objectContaining({ kind }) }));
        delivered.push(frame.params?.eventId);
      }
      const polled = await poll(room, event, { cursor });
      expect(polled.result?.events.map((event: { eventId: string }) => event.eventId)).toEqual(delivered);
      const entries = (await wire(room, logCursor)).entries;
      for (const eventId of delivered) {
        expect(entries).toContainEqual(expect.objectContaining({ method: 'trigger', payload: expect.objectContaining({ name: event, eventId }) }));
        expect(entries).toContainEqual(expect.objectContaining({ method: 'notifications/events/event', payload: expect.objectContaining({ name: event, eventId }) }));
      }
    } finally {
      push.close();
    }
  }
  const invalid = await fetch(`${office.origin}/r/${room}/trigger`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: timer, kind: 'goose' }),
  });
  expect(invalid.status).toBe(400);
});

test('a recreated room discards an earlier boot cursor and returns its current wire history', async () => {
  const room = 'recreated-shift';
  const view = await state(room);
  await call(room, 'look');
  const url = `${office.origin}/r/${room}/log?cursor=300`;
  expect(await (await fetch(url + '&boot=' + view.boot)).json()).toMatchObject({ boot: view.boot, entries: [] });
  expect(await (await fetch(url + '&boot=earlier-boot')).json()).toMatchObject({
    boot: view.boot, entries: [{ method: 'tools/call' }, { method: 'tools/call result' }],
  });
});

test('the stand-in processes and dispatches a customer through loopback MCP requests', async () => {
  const room = 'stand-in-postcard';
  expect((await state(room)).open).toBe(false);
  await act(room, 'stand-in', { enabled: true });
  try {
    await vi.waitFor(async () => {
      expect(await state(room)).toMatchObject({ open: true, standIn: true, streams: 3, clerks: 1 });
    }, { timeout: 2_500 });
    await act(room, 'bell');
    await vi.waitFor(async () => {
      expect((await state(room)).stations[0]).toMatchObject({ status: 'processing', item: 'postcard' });
    }, { timeout: 2_500 });
    time += 8_100;
    await vi.waitFor(async () => {
      expect((await state(room)).score).toMatchObject({ dispatched: 1, coins: 5 });
    }, { timeout: 2_500 });
    const log = await fetch(`${office.origin}/r/${room}/log`).then(response => response.json());
    expect(log.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: 'events/stream', summary: 'station.status' }),
      expect.objectContaining({ method: 'notifications/events/event', payload: expect.objectContaining({ name: 'station.status' }) }),
      expect.objectContaining({ method: 'tools/call', summary: 'process' }),
      expect.objectContaining({ method: 'tools/call', summary: 'dispatch' }),
      expect.objectContaining({ method: 'tools/call', summary: 'say', payload: { name: 'say', arguments: { text: 'Welcome to the counter, Mint.' } } }),
    ]));
  } finally {
    await act(room, 'stand-in', { enabled: false });
  }
  await vi.waitFor(async () => {
    expect(await state(room)).toMatchObject({ open: true, standIn: false, streams: 0 });
  });
});

test('the poll stand-in resumes cursors, greets and soothes customers, clears a jam, and dispatches', async () => {
  const room = 'stand-in-poll';
  const sim = office.registry.get(room);
  sim.addClerk();
  const waiting = sim.arrive('postcard');
  sim.process('express_tube');
  time += 110_000;
  expect(sim.snapshot()).toMatchObject({
    customers: expect.arrayContaining([expect.objectContaining({ id: waiting.id, mood: 'grumbling' })]),
    stations: expect.arrayContaining([expect.objectContaining({ id: 'chute', status: 'jammed' })]),
  });
  await act(room, 'stand-in', { enabled: true, mode: 'poll' });
  try {
    await vi.waitFor(async () => {
      expect(await state(room)).toMatchObject({
        standIn: true, streams: 0,
        customers: expect.arrayContaining([expect.objectContaining({ id: waiting.id, mood: 'happy', patienceSeconds: 55 })]),
        score: { deadLettered: 1 },
        stations: expect.arrayContaining([expect.objectContaining({ id: 'scale', status: 'processing', customerId: waiting.id })]),
      });
    });
    time += 8_000;
    await vi.waitFor(async () => {
      expect((await state(room)).score.dispatched).toBe(1);
    }, { timeout: 4_000 });
    const entries = (await wire(room)).entries;
    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ method: 'events/poll', quiet: true, payload: { name: 'station.status', cursor: null } }),
      expect.objectContaining({ method: 'events/poll', quiet: false, payload: { name: 'station.status', cursor: expect.stringMatching(/^[a-f0-9]{8}:2$/) } }),
      expect.objectContaining({ method: 'tools/call', payload: { name: 'clear', arguments: { station: 'chute' } } }),
      expect.objectContaining({ method: 'tools/call', payload: { name: 'say', arguments: { text: 'Welcome to the counter, Mint.' } } }),
      expect.objectContaining({ method: 'tools/call', payload: { name: 'say', arguments: { text: expect.any(String), customer_id: waiting.id } } }),
      expect.objectContaining({ method: 'tools/call', payload: { name: 'dispatch', arguments: { customer_id: waiting.id } } }),
    ]));
  } finally {
    await act(room, 'stand-in', { enabled: false });
  }
}, 8_000);

test('room controls accept external browser origins and serve sandbox preflight', async () => {
  const endpoint = office.origin + '/r/cross-origin-postal/state';
  const origin = 'http://127.0.0.1:5279';
  const preflight = await fetch(endpoint, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
  const sandbox = await fetch(endpoint, { headers: { Origin: 'https://other.example' } });
  expect(sandbox.status).toBe(200);
  expect(sandbox.headers.get('Access-Control-Allow-Origin')).toBe('*');
  const health = await fetch(office.origin + '/health').then(response => response.json());
  expect(health).toMatchObject({ ok: true, mode: 'production' });
});

test('the stand-in leaves when its shift expires', async () => {
  const shortShift = await startOffice({ port: 0, production: true, clerkShiftMs: 1_000 });
  const room = shortShift.origin + '/r/short-shift';
  const current = async () => await fetch(room + '/state').then(response => response.json());
  try {
    const start = await fetch(room + '/stand-in', { method: 'POST' });
    expect(await start.json()).toMatchObject({ standIn: true });
    await vi.waitFor(async () => { expect(await current()).toMatchObject({ standIn: true, streams: 3 }); });
    await vi.waitFor(async () => {
      expect(await current()).toMatchObject({ standIn: false, streams: 0, open: true });
    }, { timeout: 2_500 });
  } finally {
    await shortShift.close();
  }
});
