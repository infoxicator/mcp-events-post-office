import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CLIENT_CAPABILITIES_META_KEY, PROTOCOL_VERSION_META_KEY, SERVER_INFO_META_KEY, SUBSCRIPTION_ID_META_KEY } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { EVENT_NAMES, type OfficeEvent, type OfficeEventName, type Room } from './office';

export const EVENTS_EXTENSION = 'io.modelcontextprotocol/events';
export const PROTOCOL_VERSION = '2026-07-28';
export const SERVER_INFO = { name: 'Postman Space Post Office', title: 'Postman Space Post Office', version: '1.0.0' };
export const COMPLETE = { resultType: 'complete', _meta: { [SERVER_INFO_META_KEY]: SERVER_INFO } } as const;
export const roomSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const filter = z.strictObject({
  room: roomSlug,
  subscription_key: z.string().regex(/^[a-f0-9]{64}$/),
});
const optionalFilter = filter.partial();
export const invalidFilterArguments = (args: unknown) => args !== undefined && !optionalFilter.safeParse(args).success;
const base = z.object({ name: z.string().min(1), arguments: optionalFilter.optional() });
const replayInput = base.extend({ cursor: z.string().max(512).nullish(), maxAgeMs: z.number().int().nonnegative().nullish() });
export const pollInput = replayInput.extend({ maxEvents: z.number().int().positive().nullish() });
export const streamInput = replayInput.extend({ heartbeatMs: z.number().int().nullish() });
export const subscribeInput = replayInput.extend({
  delivery: z.object({ mode: z.string().optional(), url: z.string().max(2048), secret: z.string().max(100) }),
  ttlMs: z.number().int().positive().nullish(),
});
export const unsubscribeInput = base.extend({ delivery: z.object({ mode: z.literal('webhook').optional(), url: z.string().max(2048) }) });

const eventDetails = {
  'customer.status': {
    description: 'A customer’s status changed: they arrived at the counter, are running out of patience, or left.',
    payload: {
      kind: { type: 'string', enum: ['arrived', 'grumbling', 'left'] },
      customer_id: { type: 'string' }, name: { type: 'string' }, item: { type: 'string' },
      patience_s: { type: 'integer' },
    },
  },
  'station.status': {
    description: 'A sorting station’s status changed: its order is ready to hand over, or it jammed.',
    payload: {
      station: { type: 'string', enum: ['scale', 'press-1', 'press-2', 'chute'] }, item: { type: 'string' },
      state: { type: 'string', enum: ['ready', 'jammed'] },
      customer_id: { type: ['string', 'null'], description: 'The customer who ordered the item, if they are still waiting.' },
    },
  },
  'office.incident': {
    description: 'Something disrupted the post office: a space goose, a mail rush, meteor rain, a power flicker, space moths, or the shift closing or restarting.',
    payload: { kind: { type: 'string' }, text: { type: 'string' } },
  },
};

export function eventDefinitions(scoped: boolean, webhookOnly = false) {
  return EVENT_NAMES.map(name => ({
    name,
    description: eventDetails[name].description,
    delivery: webhookOnly ? ['webhook'] : ['poll', 'push', 'webhook'],
    inputSchema: z.toJSONSchema(scoped ? optionalFilter : filter),
    payloadSchema: { type: 'object', properties: eventDetails[name].payload },
  }));
}

export class EventError extends Error {
  constructor(readonly code: number, message: string, readonly data?: Record<string, unknown>, readonly status = 200) {
    super(message);
  }
}

export function parseEventInput<Schema extends z.ZodType>(schema: Schema, value: unknown): z.infer<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) throw new EventError(-32602, 'Invalid request parameters', undefined, 400);
  return result.data;
}

export function validateEventEnvelope(req: IncomingMessage, params?: Record<string, unknown>) {
  const version = req.headers['mcp-protocol-version'];
  if (typeof version !== 'string' || version < PROTOCOL_VERSION) return;
  const meta = z.record(z.string(), z.unknown()).safeParse(params?._meta).data ?? {};
  const missing = [PROTOCOL_VERSION_META_KEY, CLIENT_CAPABILITIES_META_KEY].filter(key => !(key in meta));
  if (missing.length) {
    throw new EventError(-32602, `params._meta is missing the required envelope key(s): ${missing.join(', ')}`, undefined, 400);
  }
  if (meta[PROTOCOL_VERSION_META_KEY] !== version) {
    throw new EventError(-32020, "mcp-protocol-version header does not match the request envelope's protocol version", undefined, 400);
  }
  if (!z.record(z.string(), z.unknown()).safeParse(meta[CLIENT_CAPABILITIES_META_KEY]).success) {
    throw new EventError(-32602, 'Invalid request parameters', undefined, 400);
  }
}

export function validateEventHeader(req: IncomingMessage, method: string, name?: string) {
  const methodHeader = req.headers['mcp-method'];
  const version = req.headers['mcp-protocol-version'];
  const claimsModern = typeof version === 'string' && version >= PROTOCOL_VERSION;
  if ((claimsModern || methodHeader !== undefined) && methodHeader !== method) {
    throw new EventError(-32020, "mcp-method header does not match the request body's method", undefined, 400);
  }
  if (!name) return;
  const nameHeader = req.headers['mcp-name'];
  if (!claimsModern && methodHeader === undefined && nameHeader === undefined) return;
  const encoded = typeof nameHeader === 'string' && nameHeader.match(/^=\?base64\?([A-Za-z0-9+/]+={0,2})\?=$/);
  const bytes = encoded ? Buffer.from(encoded[1], 'base64') : undefined;
  const decoded = bytes && encoded && bytes.toString('base64') === encoded[1] ? bytes.toString('utf8') : nameHeader;
  if (decoded !== name) throw new EventError(-32020, "mcp-name header does not match the request body's 'name' parameter", undefined, 400);
}

export interface Occurrence {
  eventId: string;
  name: OfficeEventName;
  timestamp: string;
  data: Record<string, unknown>;
  cursor?: string;
}
type Subscriber = (expired?: boolean) => void;

export class RoomEvents {
  readonly key = randomBytes(32).toString('hex');
  private readonly subscribers = new Set<Subscriber>();
  private nextStream = 0;

  constructor(readonly room: Room, private readonly now: () => number) {}

  authorize(name: string, args: z.infer<typeof optionalFilter> | undefined, requireKey: boolean): OfficeEventName {
    if (!EVENT_NAMES.includes(name as OfficeEventName)) {
      throw new EventError(-32023, 'NotFound', { kind: 'event' });
    }
    const key = args?.subscription_key;
    const validRoom = !args?.room || args.room === this.room.slug;
    const validKey = key ? timingSafeEqual(Buffer.from(key), Buffer.from(this.key)) : !requireKey;
    if (!validRoom || !validKey) {
      throw new EventError(-32024, 'This room requires its event filter from open_post_office.');
    }
    if (this.room.expiresAt <= this.now()) throw new EventError(-32024, 'This room has expired.');
    return name as OfficeEventName;
  }

  private cursor(position: number): string {
    return `${this.room.instance}:${position}`;
  }

  occurrence(event: OfficeEvent, withCursor = true): Occurrence {
    const data = event.data;
    let payload: Record<string, unknown>;
    switch (event.name) {
      case 'customer.status': {
        const { kind, customer_id, name, item, patience_s, about } = data;
        payload = { kind, customer_id, name, item,
          ...(patience_s === undefined ? {} : { patience_s }), ...(about === undefined ? {} : { about }) };
        break;
      }
      case 'station.status':
        payload = { station: data.station, item: data.item, state: data.kind, customer_id: data.customer_id ?? null };
        break;
      case 'office.incident':
        payload = { kind: data.kind, text: data.detail };
        break;
    }
    return {
      eventId: event.id,
      name: event.name,
      timestamp: new Date(event.time).toISOString(),
      data: payload,
      ...(withCursor ? { cursor: this.cursor(event.deliveryCursor!) } : {}),
    };
  }

  replay(name: OfficeEventName, cursor?: string | null, maxAgeMs?: number | null) {
    const history = this.room.deliveryHistory(name);
    const head = this.room.deliveryCursor(name);
    if (cursor == null) return { cursor: this.cursor(head), events: [], truncated: false, head };

    const match = cursor.match(/^([^:]+):(\d+)$/);
    const requested = match?.[1] === this.room.instance ? Number(match[2]) : NaN;
    const valid = Number.isSafeInteger(requested) && requested <= head;
    const retainedFloor = history.length ? history[0].deliveryCursor! - 1 : head;
    const timeFloor = this.now() - (maxAgeMs ?? Infinity);
    let floor = valid ? Math.max(requested, retainedFloor) : retainedFloor;
    for (const event of history) {
      if (event.time >= timeFloor) break;
      floor = Math.max(floor, event.deliveryCursor!);
    }
    return {
      cursor: this.cursor(floor),
      events: history.filter(event => event.deliveryCursor! > floor),
      truncated: !valid || floor > requested,
      head,
    };
  }

  poll(name: OfficeEventName, input: z.infer<typeof pollInput>) {
    const replay = this.replay(name, input.cursor, input.maxAgeMs);
    const events = replay.events.slice(0, input.maxEvents ?? replay.events.length);
    const hasMore = events.length < replay.events.length;
    const cursor = this.cursor(hasMore ? events.at(-1)!.deliveryCursor! : replay.head);
    this.room.recordDelivery(name, 'polled', events.length);
    this.room.markClerk();
    return {
      ...COMPLETE, events: events.map(event => this.occurrence(event, false)),
      cursor, truncated: replay.truncated, hasMore, nextPollMs: 3_000,
    };
  }

  stream(req: IncomingMessage, res: ServerResponse, id: string | number, name: OfficeEventName, input: z.infer<typeof streamInput>) {
    if (this.subscribers.size >= 24) {
      throw new EventError(-32025, 'This room has too many open streams.', { limit: 'streams', max: 24 });
    }
    const accept = req.headers.accept;
    if (accept && !accept.includes('text/event-stream') && !accept.includes('*/*')) {
      throw new EventError(-32600, 'This request requires Accept: text/event-stream.', undefined, 406);
    }
    const lastId = req.headers['last-event-id'];
    const heartbeatMs = Math.max(1_000, Math.min(30_000, input.heartbeatMs || 15_000));
    const _meta = { [SUBSCRIPTION_ID_META_KEY]: id };
    const clerk = req.headers['x-post-office-clerk'];
    const quest = clerk === 'stand-in' ? undefined : this.room.quest;
    const streamId = this.room.streamOpened(name, typeof clerk === 'string' ? clerk.slice(0, 100) : undefined);
    const stream = ++this.nextStream;
    const cursor = input.cursor ?? (typeof lastId === 'string' ? lastId : null);
    const replay = this.replay(name, cursor, input.maxAgeMs);
    this.room.wire({ direction: 'in', method: 'events/stream', summary: name, payload: { name, stream, cursor, heartbeatMs } });
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const frame = (body: object) => {
      if (closed || res.destroyed || res.writableEnded) return false;
      if (res.writableLength > 1024 * 1024) {
        res.destroy();
        return false;
      }
      res.write(`event: message\ndata: ${JSON.stringify(body)}\n\n`);
      return true;
    };
    const notify = (kind: string, params: Record<string, unknown>, quiet = false) => {
      if (!frame({ jsonrpc: '2.0', method: `notifications/events/${kind}`, params: { ...params, _meta } })) return;
      clearTimeout(timer);
      timer = setTimeout(() => notify('heartbeat', { cursor: this.cursor(this.room.deliveryCursor(name)) }, true), heartbeatMs);
      timer.unref();
      const wire = this.room.wire({ direction: 'out', method: `notifications/events/${kind}`, summary: `${name} · ${kind}`, quiet, payload: { ...params, stream } });
      if (kind === 'active') quest?.onStreamOpened(name, wire);
      return wire;
    };
    const eventFrame = (event: OfficeEvent) => {
      if (event.name !== name || event.deliveryCursor === undefined) return;
      const occurrence = this.occurrence(event);
      const wire = notify('event', { ...occurrence });
      if (!wire) return;
      this.room.recordDelivery(name, 'pushed', 1);
      quest?.onEventPushed(occurrence, event.deliveryCursor, wire);
    };
    const unsub = this.room.subscribe(eventFrame);
    const disconnect = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      unsub();
      this.subscribers.delete(end);
      this.room.wire({ direction: 'in', method: 'events/stream closed', summary: `${name} · disconnected`, payload: { name, stream } });
      this.room.streamClosed(streamId);
    };
    const end: Subscriber = expired => {
      if (expired) notify('terminated', { error: { code: -32024, message: 'This room has expired.' } });
      frame({ jsonrpc: '2.0', id, result: { ...COMPLETE, _meta: { ...COMPLETE._meta, ..._meta } } });
      disconnect();
      res.end();
    };
    this.subscribers.add(end);
    res.once('close', disconnect);
    notify('active', { cursor: replay.cursor, truncated: replay.truncated, heartbeatMs });
    for (const event of replay.events) eventFrame(event);
  }

  close(expired = false) {
    for (const end of this.subscribers) end(expired);
  }
}
