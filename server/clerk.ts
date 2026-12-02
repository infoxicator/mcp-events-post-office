import { setTimeout as delay } from 'node:timers/promises';
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';
import { EVENTS_EXTENSION } from './events';
import { PROTOCOL_VERSION } from './mcp';
import { EVENT_NAMES, type OfficeEventName, type OfficeSnapshot, type Station } from './office';

interface ClerkOptions {
  endpoint: string;
  filter: { room: string; subscription_key: string };
  signal: AbortSignal;
  mode?: 'push' | 'poll';
}

type RpcMessage = {
  method?: string;
  params?: { cursor?: string; truncated?: boolean };
  result?: {
    structuredContent?: unknown; isError?: boolean; content?: { text?: string }[];
    cursor?: string; events?: unknown[]; truncated?: boolean; hasMore?: boolean; nextPollMs?: number;
  };
  error?: { message: string };
};

async function* readStream(body: ReadableStream<Uint8Array>): AsyncGenerator<RpcMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (data) yield JSON.parse(data) as RpcMessage;
        boundary = buffer.indexOf('\n\n');
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function runStandIn({ endpoint, filter, signal, mode = 'push' }: ClerkOptions) {
  let requestId = 0;
  let wake: (() => void) | undefined;
  let dirty = false;
  const queueWork = () => {
    dirty = true;
    wake?.();
  };
  const request = (method: string, params: { name: string; [key: string]: unknown }, streaming = false) => fetch(endpoint, {
    method: 'POST',
    signal: streaming ? signal : AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'Mcp-Method': method,
      'Mcp-Name': params.name,
      'Mcp-Protocol-Version': PROTOCOL_VERSION,
      'X-Post-Office-Clerk': 'stand-in',
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: ++requestId, method,
      params: {
        ...params,
        _meta: {
          [PROTOCOL_VERSION_META_KEY]: PROTOCOL_VERSION,
          [CLIENT_INFO_META_KEY]: { name: 'Post Office stand-in clerk', version: '1.0.0' },
          [CLIENT_CAPABILITIES_META_KEY]: { extensions: { [EVENTS_EXTENSION]: {} } },
        },
      },
    }),
  });
  const tool = async <T>(name: string, args: Record<string, unknown> = {}) => {
    const response = await request('tools/call', { name, arguments: args });
    const message = await response.json() as RpcMessage;
    if (!response.ok || message.error || message.result?.isError || !message.result) {
      throw new Error(message.error?.message ?? message.result?.content?.[0]?.text ?? `Tool ${name} failed.`);
    }
    return message.result.structuredContent as T;
  };

  const watch = async (name: OfficeEventName) => {
    let cursor: string | null = null;
    let retryMs = 250;
    while (!signal.aborted) {
      try {
        if (mode === 'poll') {
          const response = await request('events/poll', { name, arguments: filter, cursor });
          const { result } = await response.json() as RpcMessage;
          if (!response.ok || !result) throw new Error('Poll unavailable.');
          cursor = result.cursor ?? cursor;
          retryMs = 250;
          if (result.events?.length || result.truncated) queueWork();
          await delay(result.hasMore ? 0 : result.nextPollMs ?? 3_000, undefined, { signal, ref: false });
          continue;
        }
        const response = await request('events/stream', { name, arguments: filter, cursor, heartbeatMs: 5_000 }, true);
        if (!response.ok || !response.body || !response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
          await response.body?.cancel();
          throw new Error('Push stream unavailable.');
        }
        for await (const message of readStream(response.body)) {
          signal.throwIfAborted();
          cursor = message.params?.cursor ?? cursor;
          retryMs = 250;
          if (message.method === 'notifications/events/active' || message.method === 'notifications/events/event') queueWork();
        }
      } catch {
        if (signal.aborted) break;
      }
      await delay(retryMs, undefined, { signal, ref: false }).catch(() => {});
      retryMs = Math.min(5_000, retryMs * 2);
    }
  };

  const greeted = new Set<string>();
  const workCounter = async () => {
    const state = await tool<OfficeSnapshot>('look');
    if (!state.open) return;
    const byReservation = [...state.stations].sort((a, b) => Number(Boolean(b.customerId)) - Number(Boolean(a.customerId)));
    for (const station of byReservation) {
      if (station.status === 'ready') {
        const customer = state.customers.find(customer =>
          customer.item === station.item && (!station.customerId || customer.id === station.customerId));
        if (customer) {
          await tool('dispatch', { customer_id: customer.id });
          state.customers.splice(state.customers.indexOf(customer), 1);
          station.status = 'idle';
          for (const other of state.stations) if (other.customerId === customer.id) other.customerId = null;
        }
      }
      if (station.status === 'jammed' || station.status === 'ready') {
        await tool('clear', { station: station.id });
        station.status = 'idle';
        station.customerId = null;
      }
    }
    const present = new Set(state.customers.map(customer => customer.id));
    for (const id of greeted) if (!present.has(id)) greeted.delete(id);
    const spares = state.stations.filter(station => station.status === 'processing' && !station.customerId);
    for (const customer of state.customers) {
      if (!greeted.has(customer.id)) {
        await tool('say', { text: `Welcome to the counter, ${customer.name}.` });
        greeted.add(customer.id);
      }
      if (customer.mood === 'grumbling') {
        await tool('say', { customer_id: customer.id, text: 'Thank you for waiting. I’ll be right with you.' });
      }
      if (state.stations.some(station => station.customerId === customer.id)) continue;
      const spare = spares.findIndex(station => station.item === customer.item);
      if (spare >= 0) {
        spares.splice(spare, 1);
        continue;
      }
      const item = state.menu.find(item => item.id === customer.item);
      const station = state.stations.find(station => station.kind === item?.station && station.status === 'idle');
      if (!station) continue;
      Object.assign(station, await tool<Station>('process', { item: customer.item }));
    }
  };

  const watchers = EVENT_NAMES.map(watch);
  signal.addEventListener('abort', queueWork, { once: true });
  queueWork();
  try {
    while (!signal.aborted) {
      if (!dirty) await new Promise<void>(resolve => { wake = resolve; });
      wake = undefined;
      dirty = false;
      if (signal.aborted) break;
      try {
        await workCounter();
      } catch {
        // Another clerk may have acted first. Read the counter again after a short pause.
        await delay(500, undefined, { signal, ref: false }).catch(() => {});
        queueWork();
      }
    }
  } finally {
    signal.removeEventListener('abort', queueWork);
    await Promise.all(watchers);
  }
}
