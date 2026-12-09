import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { CLIENT_CAPABILITIES_META_KEY, PROTOCOL_VERSION_META_KEY, createMcpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { runStandIn } from './clerk';
import {
  COMPLETE, EventError, RoomEvents, eventDefinitions, invalidFilterArguments, parseEventInput, pollInput, roomSlug,
  streamInput, subscribeInput, unsubscribeInput, validateEventEnvelope, validateEventHeader,
} from './events';
import { PROTOCOL_VERSION, createOfficeMcp } from './mcp';
import { EVENT_NAMES, OfficeRegistry, type Room } from './office';
import { QuestTracker, type QuestAction } from './quest';
import { WebhookHub } from './webhooks';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIST = resolve(ROOT, 'dist');
const CLERK_SHIFT_MS = 5 * 60_000;
const transportHeaders = [
  'Authorization', 'Content-Type', 'Last-Event-ID', 'Mcp-Method', 'Mcp-Name', 'Mcp-Protocol-Version', 'Mcp-Session-Id',
  'X-Post-Office-Clerk',
];
const legacyEventMethods = new Set(['events/list', 'events/subscribe', 'events/unsubscribe']);
const eventMethods = new Set([...legacyEventMethods, 'events/poll', 'events/stream']);
const happeningInput = z.enum(['goose', 'rush', 'rain', 'flicker', 'knock']);
const triggerInput = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('customer.status'), kind: z.enum(['arrived', 'grumbling', 'left']) }),
  z.strictObject({ event: z.literal('station.status'), kind: z.enum(['ready', 'jammed']), station: z.enum(['scale', 'press-1', 'press-2', 'chute']).optional() }),
  z.strictObject({ event: z.literal('office.incident'), kind: z.enum(['goose', 'rush', 'rain', 'flicker', 'moths']) }),
]);
const questInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('mode'), mode: z.enum(['quest', 'sandbox']) }),
  z.strictObject({ action: z.literal('select'), mission: z.enum(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']) }),
  z.strictObject({ action: z.literal('drill'), drill: z.enum(['summon-cooper', 'goose-checkpoint', 'jam-drill', 'webhook-ping', 'webhook-offline']) }),
  z.strictObject({ action: z.literal('skip-bonus') }),
  z.strictObject({ action: z.literal('dismiss-feedback'), id: z.number().int().positive() }),
  z.strictObject({ action: z.literal('reset') }),
  z.strictObject({ action: z.literal('dev-skip') }),
]) satisfies z.ZodType<QuestAction>;
const mediaTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.py': 'text/x-python; charset=utf-8',
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

interface OfficeOptions {
  host?: string;
  port?: number;
  publicOrigin?: string;
  fallbackOrigin?: string;
  production?: boolean;
  html?: () => Promise<string>;
  now?: () => number;
  clerkShiftMs?: number;
  allowLocalWebhooks?: boolean;
  /** How long Mission 6's "Fire in 10 seconds" waits; tests shorten it. */
  offlineDelayMs?: number;
}
interface Rpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function json(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function rpcError(res: ServerResponse, id: Rpc['id'], error: EventError) {
  json(res, {
    jsonrpc: '2.0', id: id ?? null,
    error: { code: error.code, message: error.message, ...(error.data ? { data: error.data } : {}) },
  }, error.status);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const maxBytes = 256 * 1024;
  if (Number(req.headers['content-length']) > maxBytes) throw new HttpError(413, 'Request body is too large.');
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += bytes.length;
    if (size > maxBytes) throw new HttpError(413, 'Request body is too large.');
    parts.push(bytes);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body.');
  }
}

function isLoopback(hostname: string) {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
}

function firstHeader(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.split(',', 1)[0].trim();
}

function originForHost(protocol: string, host?: string) {
  if (!host || /[\s/@?#\\%]/.test(host)) return undefined;
  return URL.parse(`${protocol}://${host}`) ?? undefined;
}

function cors(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', transportHeaders.join(', '));
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Protocol-Version, Mcp-Session-Id');
}

async function serveFile(req: IncomingMessage, res: ServerResponse, root: string, pathname: string, page = false) {
  let name: string;
  try {
    name = resolve(root, '.' + decodeURIComponent(pathname));
  } catch {
    return false;
  }
  if (!name.startsWith(root + sep)) return false;
  let bytes: Buffer | string;
  try {
    bytes = await readFile(name);
  } catch (error) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
  if (page) bytes = bytes.toString().replace(/(src|href)="\.\/assets\//g, '$1="/assets/');
  res.writeHead(200, {
    'Content-Type': mediaTypes[extname(name)] ?? 'application/octet-stream',
    'Cache-Control': pathname.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...(pathname === '/clerk.py' && { 'Content-Disposition': 'attachment; filename="clerk.py"' }),
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
  return true;
}

export async function startOffice(options: OfficeOptions = {}) {
  const now = options.now ?? Date.now;
  const bindHost = options.host ?? '127.0.0.1';
  const loopback = bindHost === '::' || bindHost === '::1' ? '[::1]' : '127.0.0.1';
  const fixedOrigin = options.publicOrigin ? new URL(options.publicOrigin).origin : undefined;
  const fallbackOrigin = options.fallbackOrigin ? new URL(options.fallbackOrigin) : undefined;
  const registry = new OfficeRegistry(now);
  const rooms = new Map<string, RoomEvents>();
  const standIns = new Map<string, { abort: AbortController; done: Promise<void>; expiresAt: number }>();
  const webhooks = new WebhookHub(options.allowLocalWebhooks ?? (!options.production && !fixedOrigin && isLoopback(bindHost)), {
    presence(slug, id, active) {
      const room = rooms.get(slug)?.room;
      if (active && room) {
        room.reopen();
        room.addClerk(id);
      }
      else room?.removeClerk(id);
    },
    exchange(slug, exchange) {
      rooms.get(slug)?.room.quest?.onWebhookExchange(exchange);
    },
    delivery(slug, name, phase, event, subscriptionId) {
      const room = rooms.get(slug)?.room;
      if (!room) return;
      const wire = room.wire({
        direction: 'out', method: 'webhook', summary: `${name} · ${phase}`,
        payload: { name, phase, ...event },
      });
      if (phase === 'delivered' && event) {
        room.recordDelivery(name, 'pushed', 1);
        if (subscriptionId) room.quest?.onWebhookDelivered(subscriptionId, wire);
      }
    },
  });
  const offlineTimers = new Set<NodeJS.Timeout>();
  // Fire Test Event: one office.incident, plus an event for any other webhook subscription in the room.
  const fireTestEvent = (room: Room) => {
    room.happening('flicker');
    if (webhooks.count(room.slug, 'customer.status')) room.summonCooper();
    if (webhooks.count(room.slug, 'station.status')) {
      const error = room.trigger({ event: 'station.status', kind: 'ready' });
      if (error) room.startJamDrill();
    }
  };
  let vite: Awaited<ReturnType<typeof import('vite')['createServer']>> | undefined;
  let bundled: Promise<string> | undefined;
  const html = options.html ?? (options.production
    ? () => readFile(resolve(DIST, 'mcp/mcp-app.html'), 'utf8')
    : () => {
      bundled ??= (async () => {
        const { build } = await import('vite');
        const result = await build({ root: ROOT, configFile: resolve(ROOT, 'vite.mcp.config.ts'), build: { write: false } });
        const outputs = Array.isArray(result) ? result : [result];
        const page = outputs.flatMap(output => 'output' in output ? output.output : [])
          .find(asset => asset.type === 'asset' && asset.fileName === 'mcp-app.html');
        if (page?.type !== 'asset') throw new Error('The MCP app build did not produce HTML.');
        return typeof page.source === 'string' ? page.source : Buffer.from(page.source).toString('utf8');
      })().catch(error => {
        bundled = undefined;
        throw error;
      });
      return bundled;
    });

  const attach = (room: Room) => {
    let events = rooms.get(room.slug);
    if (!events) {
      events = new RoomEvents(room, now);
      const eventChannel = events;
      const quest = room.quest = new QuestTracker();
      quest.dev = !options.production;
      rooms.set(room.slug, eventChannel);
      room.subscribe(event => {
        if (event.deliveryCursor === undefined) return;
        const occurrence = eventChannel.occurrence(event);
        const evidence = () => room.wire({
          direction: 'in', method: 'quest occurrence', summary: `${event.name} · ${event.data.kind}`, payload: occurrence,
        });
        if (event.name === 'office.incident' && event.data.kind !== 'closing' && event.data.kind !== 'fresh_shift' &&
            quest.wantsCheckpoint() && room.streamCount(event.name) === 0) {
          quest.captureCheckpoint(`${room.instance}:${event.deliveryCursor - 1}`, event.id, evidence());
        }
        quest.onOfficeEvent(event, evidence);
        webhooks.publish(room.slug, occurrence);
      });
    }
    return events;
  };

  const getRoom = (slug?: string) => attach(registry.get(slug)).room;
  let activeRoomSlug: string | undefined;
  const openRoom = (slug?: string) => {
    const room = attach(registry.create(slug)).room;
    if (room.expiresAt <= now()) room.reset();
    else room.reopen();
    return room;
  };
  const handlers = new Map<string, ReturnType<typeof toNodeHandler>>();
  const getMcpHandler = (origin: string, scopedRoom: string | undefined, standIn: boolean) => {
    const key = `${origin}|${scopedRoom ?? ''}|${standIn}`;
    let handler = handlers.get(key);
    if (!handler) {
      const mcp = createMcpHandler(() => createOfficeMcp({
        origin, scopedRoom, html,
        isStandIn: standIn,
        openRoom: slug => {
          const room = openRoom(slug);
          if (!scopedRoom) activeRoomSlug = room.slug;
          return room;
        },
        room: slug => {
          const room = getRoom(slug ?? activeRoomSlug);
          if (room.expiresAt <= now()) throw new Error('This room has expired.');
          return room;
        },
        subscriptionKey: slug => attach(getRoom(slug)).key,
      }));
      handler = toNodeHandler({
        async fetch(request, options) {
          const rpc = options?.parsedBody as Rpc | undefined;
          const discover = rpc?.method === 'server/discover';
          const initialize = rpc?.method === 'initialize';
          const modernTool = rpc?.method === 'tools/call' && request.headers.get('Mcp-Protocol-Version') === PROTOCOL_VERSION;
          if (!discover && !initialize && !modernTool) return mcp.fetch(request, options);
          if (discover && !request.headers.has('Mcp-Protocol-Version') && !rpc.params?._meta) {
            // Lightweight clients can bootstrap discovery before constructing their 2026 envelope.
            const headers = new Headers(request.headers);
            headers.set('Mcp-Protocol-Version', PROTOCOL_VERSION);
            if (!headers.has('Mcp-Method')) headers.set('Mcp-Method', 'server/discover');
            request = new Request(request, { headers });
            options = {
              ...options,
              parsedBody: { ...rpc, params: {
                ...rpc.params, _meta: { [PROTOCOL_VERSION_META_KEY]: PROTOCOL_VERSION, [CLIENT_CAPABILITIES_META_KEY]: {} },
              } },
            };
          }
          const response = await mcp.fetch(request, options);
          if (!response.headers.get('Content-Type')?.includes('application/json')) return response;
          const message = await response.json() as {
            jsonrpc: '2.0'; id: Rpc['id']; result?: { capabilities?: Record<string, unknown> };
            error?: { code: number; message: string };
          };
          const headers = new Headers(response.headers);
          headers.delete('Content-Length');
          if ((discover || initialize) && message.result?.capabilities) message.result.capabilities.events = {};
          const name = rpc?.params?.name;
          if (modernTool && typeof name === 'string' && message.error?.code === -32602 && message.error.message === `Tool ${name} not found`) {
            return Response.json({
              jsonrpc: '2.0', id: message.id,
              result: { ...COMPLETE, isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] },
            }, { headers });
          }
          return Response.json(message, { status: response.status, headers });
        },
      });
      handlers.set(key, handler);
    }
    return handler;
  };

  const request = async (req: IncomingMessage, res: ServerResponse) => {
    const address = http.address();
    if (!address || typeof address === 'string') throw new HttpError(503, 'The office is starting.');
    const local = new URL(`http://${loopback}:${address.port}`);
    const forwardedProto = firstHeader(req.headers['x-forwarded-proto']);
    const forwardedProtocol = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : undefined;
    const protocol = forwardedProtocol ?? (fallbackOrigin?.protocol === 'https:' ? 'https' : 'http');
    const host = originForHost('http', req.headers.host);
    const forwarded = originForHost(protocol, firstHeader(req.headers['x-forwarded-host']));
    const publicRequest = Boolean(fixedOrigin || fallbackOrigin || forwarded || forwardedProtocol || !isLoopback(bindHost));
    const requestedOrigin = forwarded ?? (host && !isLoopback(host.hostname) ? originForHost(protocol, req.headers.host) : undefined)
      ?? fallbackOrigin ?? originForHost(protocol, req.headers.host) ?? local;
    const origin = fixedOrigin ?? (publicRequest ? requestedOrigin.origin : local.origin);
    const url = new URL(req.url ?? '/', local);
    const scoped = url.pathname.match(/^\/r\/([^/]+)(?:\/(.*))?$/);
    const scopedRoom = scoped?.[1];
    const action = scoped?.[2];
    const mcp = url.pathname === '/mcp' || Boolean(scopedRoom && action === 'mcp');
    const api = scopedRoom && action && ['state', 'log', 'stand-in', 'bell', 'happening', 'trigger', 'reset', 'control', 'quest'].includes(action);
    if (mcp || scopedRoom || url.pathname.startsWith('/mcp/assets/')) {
      cors(res);
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (!publicRequest && (!host || !isLoopback(host.hostname) || (host.port || '80') !== String(address.port))) {
        throw new HttpError(403, 'Invalid Host header.');
      }
      if (scopedRoom && !roomSlug.safeParse(scopedRoom).success) throw new HttpError(400, 'Invalid room name.');
      if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    }

    if (mcp) {
      if (scopedRoom) getRoom(scopedRoom);
      let body: unknown;
      if (req.method === 'POST') {
        try {
          body = await readJson(req);
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          rpcError(res, null, new EventError(-32700, error.message, undefined, error.status));
          return;
        }
      }
      const rpc = body as Rpc | undefined;
      const standIn = req.headers['x-post-office-clerk'] === 'stand-in';
      const version = firstHeader(req.headers['mcp-protocol-version']);
      const envelopeVersion = (rpc?.params?._meta as Record<string, unknown> | undefined)?.[PROTOCOL_VERSION_META_KEY];
      const modern = (version !== undefined && version >= PROTOCOL_VERSION)
        || (typeof envelopeVersion === 'string' && envelopeVersion >= PROTOCOL_VERSION);
      if (rpc?.method && (modern ? eventMethods : legacyEventMethods).has(rpc.method)) {
        const method = rpc.method;
        const envelope = modern ? COMPLETE : {};
        let eventRoom: Room | undefined;
        try {
          if (rpc.jsonrpc !== '2.0' || (typeof rpc.id !== 'string' && typeof rpc.id !== 'number')) {
            throw new EventError(-32600, 'An event request must have a JSON-RPC ID.', undefined, 400);
          }
          if (modern) {
            if (!version) throw new EventError(-32020, 'The MCP-Protocol-Version header is required.', undefined, 400);
            if (version !== PROTOCOL_VERSION) throw new EventError(-32022, 'Unsupported protocol version.', undefined, 400);
            validateEventEnvelope(req, rpc.params);
            validateEventHeader(req, method);
          }
          if (method === 'events/list') {
            parseEventInput(z.object({ cursor: z.string().nullish() }).optional(), rpc.params);
            const room = rooms.get(scopedRoom ?? activeRoomSlug ?? '')?.room;
            if (room) {
              const wire = room.wire({ direction: 'in', method, summary: method, payload: {} });
              if (!standIn) room.quest?.onEventsList(Boolean(scopedRoom), wire);
            }
            json(res, { jsonrpc: '2.0', id: rpc.id, result: { ...envelope, events: eventDefinitions(Boolean(scopedRoom), !modern) } });
            return;
          }
          const inputSchema = method === 'events/poll' ? pollInput : method === 'events/stream' ? streamInput
            : method === 'events/subscribe' ? subscribeInput : unsubscribeInput;
          const input = parseEventInput(inputSchema, rpc.params);
          if (modern) validateEventHeader(req, method, input.name);
          const slug = scopedRoom ?? input.arguments?.room;
          const events = slug && rooms.get(slug);
          if (!events) throw new EventError(-32024, 'Use the room event filter from open_post_office.');
          const room = eventRoom = events.room;
          const name = events.authorize(input.name, input.arguments, !scopedRoom);
          if (method === 'events/stream') {
            events.stream(req, res, rpc.id, name, streamInput.parse(input));
            return;
          }
          let result: object = envelope;
          let webhookId: string | undefined;
          let removedId: string | undefined;
          if (method === 'events/poll') {
            const poll = pollInput.parse(input);
            const page = events.poll(name, poll);
            const quiet = page.events.length === 0;
            room.wire({ direction: 'in', method, summary: name, quiet, payload: { name, cursor: poll.cursor ?? null } });
            const wire = room.wire({
              direction: 'out', method: 'events/poll result', summary: name + ' · ' + page.events.length + ' events', quiet,
              payload: { name, cursor: page.cursor, events: page.events, truncated: page.truncated },
            });
            if (!standIn) room.quest?.onPollResult(name, poll.cursor, page, wire);
            json(res, { jsonrpc: '2.0', id: rpc.id, result: page });
            return;
          }
          room.wire({
            direction: 'in', method, summary: name,
            payload: { name, ...('cursor' in input ? { cursor: input.cursor } : {}) },
          });
          if (method === 'events/subscribe') {
            const subscription = subscribeInput.parse(input);
            const registered = await webhooks.subscribe(room.slug, name, subscription, () => {
              const replay = events.replay(name, subscription.cursor, subscription.maxAgeMs);
              return { ...replay, events: replay.events.map(event => events.occurrence(event)) };
            }, room.expiresAt);
            webhookId = registered.id;
            result = { ...envelope, ...registered };
          } else {
            removedId = webhooks.unsubscribe(room.slug, name, unsubscribeInput.parse(input).delivery.url);
          }
          const wire = room.wire({ direction: 'out', method: method + ' result', summary: name, payload: result });
          if (webhookId && !standIn) room.quest?.onWebhookSubscribed(webhookId, wire);
          if (removedId && !standIn) room.quest?.onWebhookUnsubscribed(removedId);
          json(res, { jsonrpc: '2.0', id: rpc.id, result });
        } catch (error) {
          if (!(error instanceof EventError)) throw error;
          const filterError = (error.code === -32024 && /filter/.test(error.message))
            || (error.code === -32602 && method !== 'events/list' && invalidFilterArguments(rpc.params?.arguments));
          const candidate = rpc.params?.arguments as { room?: unknown } | undefined;
          const fallback = scopedRoom ?? (typeof candidate?.room === 'string' && rooms.has(candidate.room) ? candidate.room : activeRoomSlug);
          const room = eventRoom ?? (filterError ? rooms.get(fallback ?? '')?.room : undefined);
          if (room) {
            const wire = room.wire({
              direction: 'out', method: method + ' result', summary: String(rpc.params?.name ?? method),
              payload: { isError: true, code: error.code, text: error.message },
            });
            if (filterError && !standIn) room.quest?.onEventError(wire);
            else if (!standIn && method === 'events/unsubscribe' && error.code === -32023) room.quest?.onUnsubscribeMissing(wire);
            else if (!standIn && method === 'events/subscribe' && error.code === -32027) room.quest?.onChallengeFailed(wire);
          }
          rpcError(res, rpc.id, error);
        }
        return;
      }
      await getMcpHandler(origin, scopedRoom, standIn)(req, res, body);
      return;
    }

    if (url.pathname === '/health' && req.method === 'GET') {
      json(res, { ok: true, name: 'Postman Space Post Office', rooms: rooms.size, mode: options.production ? 'production' : 'development' });
      return;
    }

    if (api) {
      const room = getRoom(scopedRoom);
      webhooks.prune();
      const state = (view = room.snapshot()) => ({
        ...view,
        standInRemainingMs: Math.max(0, (standIns.get(room.slug)?.expiresAt ?? 0) - Date.now()),
        subscriptions: EVENT_NAMES.map(name => ({
          name, streams: room.streamCount(name), webhooks: webhooks.count(room.slug, name), ...room.deliveryStats(name),
        })),
      });
      if (req.method === 'GET' && action === 'state') {
        json(res, state(room.watch()));
        return;
      }
      if (req.method === 'GET' && action === 'log') {
        const cursor = Number(url.searchParams.get('cursor') ?? url.searchParams.get('after') ?? 0);
        if (!Number.isSafeInteger(cursor) || cursor < 0) throw new HttpError(400, 'Invalid log cursor.');
        const boot = url.searchParams.get('boot');
        json(res, { boot: room.instance, ...room.wireSince(boot && boot !== room.instance ? 0 : cursor) });
        return;
      }
      if (req.method !== 'POST' || action === 'state' || action === 'log') throw new HttpError(405, 'Method not allowed.');
      const raw = await readJson(req);
      if (action === 'quest') {
        const input = questInput.safeParse(raw);
        if (!input.success) throw new HttpError(400, 'Invalid quest action.');
        if (room.expiresAt <= now()) throw new HttpError(410, 'This room has expired.');
        const quest = room.quest!;
        switch (input.data.action) {
          case 'mode':
            quest.setMode(input.data.mode);
            break;
          case 'select':
            if (!quest.select(input.data.mission)) throw new HttpError(409, 'Complete the preceding missions first.');
            break;
          case 'skip-bonus':
            if (!quest.skipBonus()) throw new HttpError(409, 'Complete Missions 1–5 before skipping the bonus.');
            break;
          case 'dev-skip':
            if (!quest.dev) throw new HttpError(403, 'Skipping missions only works on a dev server.');
            quest.devSkip();
            break;
          case 'reset':
            quest.reset();
            break;
          case 'dismiss-feedback':
            quest.dismissFeedback(input.data.id);
            break;
          case 'drill': {
            if (quest.mode !== 'quest') throw new HttpError(409, 'Switch to Quest to run a drill.');
            switch (input.data.drill) {
              case 'summon-cooper':
                room.summonCooper();
                break;
              case 'goose-checkpoint': {
                room.tick();
                const cursor = `${room.instance}:${room.deliveryCursor('office.incident')}`;
                room.happening('goose');
                const event = room.deliveryHistory('office.incident').findLast(entry => entry.data.kind === 'goose')!;
                const wire = room.wire({
                  direction: 'in', method: 'quest drill', summary: 'Space Goose checkpoint',
                  payload: { cursor, occurrence: attach(room).occurrence(event) },
                });
                quest.captureCheckpoint(cursor, event.id, wire);
                break;
              }
              case 'jam-drill':
                room.startJamDrill();
                break;
              case 'webhook-ping':
                fireTestEvent(room);
                break;
              case 'webhook-offline': {
                // Fire later, so the player can disconnect first and see the webhook still deliver.
                const delayMs = options.offlineDelayMs ?? 10_000;
                if (!quest.armOffline(Date.now() + delayMs)) break;
                const timer = setTimeout(() => {
                  offlineTimers.delete(timer);
                  if (!rooms.has(room.slug)) return;
                  const quietMs = Math.round(delayMs * 0.6);
                  const connected = room.streams > 0 || Date.now() - room.lastClientRequestAt < quietMs;
                  const subscribed = webhooks.count(room.slug, 'office.incident') > 0;
                  const wire = room.wire({
                    direction: 'in', method: 'quest drill', summary: 'Delayed webhook test',
                    payload: { connected, subscribed, openStreams: room.streams },
                  });
                  quest.offlineFired(connected, subscribed, wire);
                  fireTestEvent(room);
                }, delayMs);
                timer.unref();
                offlineTimers.add(timer);
                break;
              }
            }
            break;
          }
        }
        json(res, state());
        return;
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'Invalid control request.');
      const input = raw as { action?: string; type?: string; kind?: string; enabled?: boolean; mode?: 'push' | 'poll' };
      const control = action === 'control' ? input.action : action;
      if (room.expiresAt <= now() && control !== 'reset') throw new HttpError(410, 'This room has expired.');
      switch (control) {
        case 'stand-in': {
          if (input.enabled !== undefined && typeof input.enabled !== 'boolean') throw new HttpError(400, 'Invalid stand-in setting.');
          if (input.mode !== undefined && input.mode !== 'push' && input.mode !== 'poll') throw new HttpError(400, 'Invalid stand-in delivery mode.');
          const current = standIns.get(room.slug);
          if (input.enabled ?? !current) {
            if (!current) {
              room.reopen();
              const abort = new AbortController();
              const duration = options.clerkShiftMs ?? CLERK_SHIFT_MS;
              const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(duration)]);
              room.standIn = true;
              const clerk = { abort, done: Promise.resolve(), expiresAt: Date.now() + duration };
              standIns.set(room.slug, clerk);
              clerk.done = runStandIn({
                endpoint: `${local.origin}/r/${room.slug}/mcp`,
                filter: { room: room.slug, subscription_key: attach(room).key },
                signal, mode: input.mode,
              }).catch(error => {
                if (!signal.aborted) console.error('Stand-in clerk ended:', error);
              }).finally(() => {
                if (standIns.get(room.slug) === clerk) {
                  standIns.delete(room.slug);
                  room.standIn = false;
                }
              });
            }
          } else if (current) {
            current.abort.abort();
            await current.done;
          }
          break;
        }
        case 'bell':
          room.happening('knock');
          break;
        case 'happening': {
          const kind = happeningInput.safeParse(input.type ?? input.kind);
          if (!kind.success) throw new HttpError(400, 'Unknown street happening.');
          room.happening(kind.data);
          break;
        }
        case 'trigger': {
          const trigger = triggerInput.safeParse(raw);
          if (!trigger.success) throw new HttpError(400, 'Unknown event or trigger kind.');
          room.tick();
          const cursor = room.cursor;
          const error = room.trigger(trigger.data);
          if (error) throw new HttpError(409, error);
          const events = attach(room);
          for (const event of room.eventsSince(cursor).events) {
            if (event.deliveryCursor === undefined) continue;
            room.wire({ direction: 'in', method: 'trigger', summary: `${event.name} · ${event.data.kind}`, payload: events.occurrence(event) });
          }
          break;
        }
        case 'reset':
          room.reset();
          break;
        default:
          throw new HttpError(400, 'Unknown counter control.');
      }
      json(res, state());
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
    if (url.pathname === '/clerk.py' && await serveFile(req, res, resolve(ROOT, 'public'), url.pathname)) return;
    if (/^\/(?:mcp\/)?assets\//.test(url.pathname)) res.setHeader('Access-Control-Allow-Origin', '*');
    if (options.production) {
      const page = url.pathname === '/' || Boolean(scopedRoom && !action);
      if (await serveFile(req, res, DIST, page ? '/index.html' : url.pathname, page)) return;
    } else {
      if (scopedRoom && !action) req.url = '/';
      await new Promise<void>((done, reject) => {
        res.once('finish', done);
        res.once('close', done);
        vite!.middlewares(req, res, (error?: Error) => error ? reject(error) : done());
      });
      if (res.writableEnded || res.destroyed) return;
    }
    throw new HttpError(404, 'Not found.');
  };

  const http = createServer((req, res) => void request(req, res).catch(error => {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) { res.destroy(); return; }
    if (error instanceof HttpError) json(res, { error: error.message }, error.status);
    else {
      console.error(error);
      json(res, { error: 'The post office could not complete this request.' }, 500);
    }
  }));
  if (!options.production) {
    const { createServer: createVite } = await import('vite');
    vite = await createVite({ root: ROOT, server: { middlewareMode: true, hmr: { server: http } }, appType: 'spa' });
    vite.watcher.on('change', () => { bundled = undefined; });
  }

  http.listen(options.port ?? 5277, bindHost);
  try {
    await once(http, 'listening');
  } catch (error) {
    await vite?.close();
    throw error;
  }
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('The office did not bind to a TCP port.');
  const origin = fixedOrigin ?? fallbackOrigin?.origin ?? `http://${loopback}:${address.port}`;
  const ticks = setInterval(() => {
    const time = now();
    for (const events of rooms.values()) {
      events.room.tick(time);
      if (time >= events.room.expiresAt) {
        events.close(true);
        standIns.get(events.room.slug)?.abort.abort();
      }
    }
    webhooks.prune();
  }, 250);
  ticks.unref();
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    clearInterval(ticks);
    for (const clerk of standIns.values()) clerk.abort.abort();
    for (const events of rooms.values()) events.close();
    webhooks.close();
    for (const timer of offlineTimers) clearTimeout(timer);
    const stopped = new Promise<void>((done, reject) => http.close(error => error ? reject(error) : done()));
    http.closeIdleConnections();
    await Promise.all([stopped, vite?.close(), ...[...standIns.values()].map(clerk => clerk.done)]);
  })();
  return { http, origin, registry, close };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const vercelHost = process.env.VERCEL_ENV === 'production'
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL
    : process.env.VERCEL_URL;
  const office = await startOffice({
    port: Number(process.env.PORT ?? 5277),
    host: process.env.HOST ?? '127.0.0.1',
    publicOrigin: process.env.POST_OFFICE_ORIGIN || process.env.PUBLIC_ORIGIN || process.env.ASTRO_EXT_URL_MCP,
    fallbackOrigin: vercelHost ? `https://${vercelHost}` : undefined,
    production: process.argv.includes('--production'),
    allowLocalWebhooks: process.env.POST_OFFICE_LOCAL_WEBHOOKS === '1' ? true : undefined,
  });
  console.log(`Postman Space Post Office at ${office.origin}\nMCP endpoint ${office.origin}/mcp`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { void office.close().catch(error => { console.error(error); process.exitCode = 1; }); });
  }
}
