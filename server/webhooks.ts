import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { EventError, type Occurrence } from './events';
import type { OfficeEventName } from './office';

type CallbackFailure = 'connection_refused' | 'timeout' | 'tls_error' | 'http_4xx' | 'http_5xx' | 'challenge_failed';
type Delivery = { cursor: string; event?: Occurrence; control?: object };
/** One HTTP request the server sent to a callback, as the quest's Webhook log shows it. The secret is never included. */
export interface WebhookExchange {
  kind: 'verification' | 'event';
  name: OfficeEventName;
  subscriptionId: string;
  host: string;
  headers: { 'webhook-id': string; 'webhook-timestamp': string; 'webhook-signature': string };
  body: string;
  attempt: number;
  status?: number;
  outcome: 'echoed' | 'delivered' | 'declined' | 'retrying' | 'failed' | CallbackFailure;
}
interface WebhookObserver {
  presence(room: string, id: string, active: boolean): void;
  exchange?(room: string, exchange: WebhookExchange): void;
  delivery(room: string, name: OfficeEventName, phase: 'verification' | 'delivered' | 'declined' | 'failed', event?: Occurrence, subscriptionId?: string): void;
}
interface Subscription {
  id: string;
  clerk: string;
  room: string;
  name: OfficeEventName;
  url: URL;
  secret: string;
  expiresAt: number;
  cursor: string;
  queue: Delivery[];
  draining: boolean;
  abort: AbortController;
}

const privateAddresses = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) privateAddresses.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) privateAddresses.addSubnet(address, bits, 'ipv6');
const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');

function callbackUrl(value: string, local: boolean): URL {
  const url = URL.parse(value);
  if (!url || url.username || url.password || url.hash ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new EventError(-32602, 'Webhook callbacks must use HTTPS.');
  }
  return url;
}

export function secretBytes(secret: string): Buffer | null {
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)) return null;
  const encoded = secret.slice(6);
  const bytes = Buffer.from(encoded, 'base64');
  return bytes.length >= 24 && bytes.length <= 64 && bytes.toString('base64').replace(/=+$/, '') === encoded.replace(/=+$/, '') ? bytes : null;
}

function hmac(key: Buffer, id: string, timestamp: string, body: string): Buffer {
  return createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
}

export function signedHeaders(secret: string, id: string, body: string, subscriptionId: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const key = secretBytes(secret);
  if (!key) throw new Error('Invalid webhook secret.');
  return {
    'Content-Type': 'application/json',
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': `v1,${hmac(key, id, timestamp, body).toString('base64')}`,
    'X-MCP-Subscription-Id': subscriptionId,
  };
}

export function verifySignature(secret: string, id: string, timestamp: string, body: string, signature: string): boolean {
  const key = secretBytes(secret);
  if (!key || !/^v1,[A-Za-z0-9+/]+={0,2}$/.test(signature)) return false;
  const expected = hmac(key, id, timestamp, body);
  const actual = Buffer.from(signature.slice(3), 'base64');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

class CallbackError extends Error {
  constructor(readonly reason: CallbackFailure) { super(reason); }
}

async function callbackAddress(url: URL) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol === 'http:') {
    return hostname === '::1' ? { address: '::1', family: 6 } : { address: '127.0.0.1', family: 4 };
  }
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await lookup(hostname, { all: true });
  const routable = ({ address, family }: { address: string; family: number }) => family === 4
    ? !privateAddresses.check(address, 'ipv4')
    : globalIPv6.check(address, 'ipv6') && !privateAddresses.check(address, 'ipv6');
  if (addresses.length === 0 || !addresses.every(routable)) throw new CallbackError('challenge_failed');
  return addresses[0];
}

async function post(url: URL, body: string, headers: Record<string, string>, signal: AbortSignal, readBody: boolean) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(6_000)]);
  const address = await callbackAddress(url);
  deadline.throwIfAborted();
  const request = url.protocol === 'http:' ? httpRequest : httpsRequest;
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(url, {
      method: 'POST', signal: deadline, agent: false, headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
      lookup: (_name, options, done) => {
        if (options.all) done(null, [address]);
        else done(null, address.address, address.family);
      },
    }, res => {
      const status = res.statusCode ?? 500;
      if (!readBody || status < 200 || status >= 300) {
        res.destroy();
        resolve({ status, body: '' });
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 4_096) res.destroy(new CallbackError('challenge_failed'));
        else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function callbackFailure(error: unknown): CallbackFailure {
  if (error instanceof CallbackError) return error.reason;
  const cause = error as NodeJS.ErrnoException;
  if (cause?.name === 'TimeoutError' || (cause?.cause as Error)?.name === 'TimeoutError') return 'timeout';
  if (/TLS|CERT|SSL/.test(cause?.code ?? '')) return 'tls_error';
  return 'connection_refused';
}

const shown = (headers: Record<string, string>) => ({
  'webhook-id': headers['webhook-id'], 'webhook-timestamp': headers['webhook-timestamp'], 'webhook-signature': headers['webhook-signature'],
});

function identity(room: string, name: string, url: URL) {
  return 'sub_' + createHash('sha256').update(JSON.stringify([room, name, url.href])).digest('hex');
}

export class WebhookHub {
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly verifications = new Map<string, AbortController>();

  constructor(private readonly allowLocal = false, private readonly observer?: WebhookObserver) {}

  async subscribe(
    room: string,
    name: OfficeEventName,
    input: { delivery: { mode?: string; url: string; secret: string }; ttlMs?: number | null },
    replay: () => { cursor: string; events: Occurrence[]; truncated: boolean },
    expiresAt: number,
  ) {
    const { delivery } = input;
    if (delivery.mode !== undefined && delivery.mode !== 'webhook') {
      throw new EventError(-32026, 'events/subscribe uses webhook delivery.', { feature: 'deliveryMode', value: delivery.mode });
    }
    const url = callbackUrl(delivery.url, this.allowLocal);
    if (!secretBytes(delivery.secret)) throw new EventError(-32602, 'Invalid whsec_ webhook secret.');
    this.prune();
    const id = identity(room, name, url);
    const existing = this.subscriptions.get(id);
    const refreshBefore = () => Math.min(expiresAt, Date.now() + Math.min(Math.max(input.ttlMs ?? 300_000, 1_000), 300_000));
    if (existing?.secret === delivery.secret) {
      existing.expiresAt = refreshBefore();
      const position = existing.queue.length || existing.draining ? undefined : replay();
      if (position && position.events.length === 0 && !position.truncated) existing.cursor = position.cursor;
      return { id, refreshBefore: new Date(existing.expiresAt).toISOString(), cursor: existing.cursor, truncated: false };
    }

    if (this.verifications.has(id) || this.verifications.size >= 24 ||
        (!existing && this.subscriptions.size >= 100)) {
      throw new EventError(-32025, 'The webhook subscription limit was reached.', { limit: 'subscriptions' });
    }
    const abort = new AbortController();
    this.verifications.set(id, abort);
    const challenge = randomUUID();
    const body = JSON.stringify({ type: 'verification', challenge });
    const headers = signedHeaders(delivery.secret, `msg_verification_${randomUUID()}`, body, id);
    const record: WebhookExchange = { kind: 'verification', name, subscriptionId: id, host: url.host, headers: shown(headers), body, attempt: 1, outcome: 'challenge_failed' };
    try {
      this.observer?.delivery(room, name, 'verification');
      const response = await post(url, body, headers, abort.signal, true);
      record.status = response.status;
      if (response.status < 200 || response.status >= 300) {
        throw new CallbackError(response.status >= 500 ? 'http_5xx' : response.status >= 400 ? 'http_4xx' : 'challenge_failed');
      }
      const echo: unknown = JSON.parse(response.body || 'null')?.challenge;
      const expected = Buffer.from(challenge);
      const actual = typeof echo === 'string' ? Buffer.from(echo) : Buffer.alloc(0);
      if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw new CallbackError('challenge_failed');
      record.outcome = 'echoed';
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'challenge_failed' : callbackFailure(error);
      record.outcome = reason;
      throw new EventError(-32027, 'The callback did not verify.', { reason });
    } finally {
      this.verifications.delete(id);
      this.observer?.exchange?.(room, record);
    }
    if (abort.signal.aborted || expiresAt <= Date.now()) throw new EventError(-32024, 'The room or subscription ended.');
    if (existing && this.subscriptions.get(id) === existing) {
      existing.secret = delivery.secret;
      existing.expiresAt = refreshBefore();
      return { id, refreshBefore: new Date(existing.expiresAt).toISOString(), cursor: existing.cursor, truncated: false };
    }

    const position = replay();
    const subscription: Subscription = {
      id, clerk: identity(room, 'webhook-clerk', url), room, name, url, secret: delivery.secret, expiresAt: refreshBefore(), cursor: position.cursor,
      queue: position.events.map(event => ({ cursor: event.cursor!, event })), draining: false, abort,
    };
    this.subscriptions.set(id, subscription);
    this.observer?.presence(room, subscription.clerk, true);
    void this.drain(subscription);
    return { id, refreshBefore: new Date(subscription.expiresAt).toISOString(), cursor: position.cursor, truncated: position.truncated };
  }

  unsubscribe(room: string, name: OfficeEventName, value: string) {
    const id = identity(room, name, callbackUrl(value, this.allowLocal));
    this.prune();
    this.verifications.get(id)?.abort();
    if (!this.remove(id)) throw new EventError(-32023, 'No matching webhook subscription.', { kind: 'subscription' });
    return id;
  }

  publish(room: string, event: Occurrence) {
    this.prune();
    for (const subscription of this.subscriptions.values()) {
      if (subscription.room !== room || subscription.name !== event.name) continue;
      if (subscription.queue.length >= 300) {
        subscription.queue.splice(1);
        subscription.queue.push({ cursor: event.cursor!, control: { type: 'gap', cursor: event.cursor } });
      } else {
        subscription.queue.push({ cursor: event.cursor!, event });
      }
      void this.drain(subscription);
    }
  }

  private async drain(subscription: Subscription) {
    if (subscription.draining) return;
    subscription.draining = true;
    try {
      while (subscription.queue.length && !subscription.abort.signal.aborted && subscription.expiresAt > Date.now()) {
        const { event, cursor, control } = subscription.queue[0];
        const body = JSON.stringify(event ?? control);
        const id = event?.eventId ?? `msg_${randomUUID()}`;
        let phase: 'delivered' | 'declined' | 'failed' = 'failed';
        const waits = [0, 1_000, 2_000];
        for (const [index, wait] of waits.entries()) {
          if (wait) await delay(wait, undefined, { signal: subscription.abort.signal, ref: false });
          if (subscription.expiresAt <= Date.now()) break;
          const headers = signedHeaders(subscription.secret, id, body, subscription.id);
          const record: WebhookExchange = {
            kind: 'event', name: subscription.name, subscriptionId: subscription.id, host: subscription.url.host,
            headers: shown(headers), body, attempt: index + 1, outcome: index + 1 < waits.length ? 'retrying' : 'failed',
          };
          try {
            const response = await post(subscription.url, body, headers, subscription.abort.signal, false);
            record.status = response.status;
            if (response.status >= 200 && response.status < 300) {
              phase = record.outcome = 'delivered';
              break;
            }
            if (response.status === 410 || response.status === 413) {
              phase = record.outcome = 'declined';
              break;
            }
          } catch (error) {
            if (subscription.abort.signal.aborted) return;
            if (index + 1 === waits.length) record.outcome = callbackFailure(error);
          } finally {
            if (!subscription.abort.signal.aborted) this.observer?.exchange?.(subscription.room, record);
          }
        }
        if (subscription.abort.signal.aborted) return;
        this.observer?.delivery(subscription.room, subscription.name, phase, event, subscription.id);
        subscription.cursor = cursor;
        subscription.queue.shift();
      }
    } catch {
      // Removing an expired or cancelled subscription interrupts its retry delay.
    } finally {
      subscription.draining = false;
    }
  }

  private remove(id: string) {
    const subscription = this.subscriptions.get(id);
    if (!subscription) return false;
    this.subscriptions.delete(id);
    subscription.abort.abort();
    if (![...this.subscriptions.values()].some(entry => entry.clerk === subscription.clerk)) {
      this.observer?.presence(subscription.room, subscription.clerk, false);
    }
    return true;
  }

  prune() {
    for (const [id, subscription] of this.subscriptions) {
      if (subscription.expiresAt <= Date.now()) this.remove(id);
    }
  }

  count(room: string, name: OfficeEventName) {
    this.prune();
    return [...this.subscriptions.values()].filter(subscription => subscription.room === room && subscription.name === name).length;
  }

  close() {
    for (const id of this.subscriptions.keys()) this.remove(id);
    for (const abort of this.verifications.values()) abort.abort();
  }
}
