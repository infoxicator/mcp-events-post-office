/** In-memory simulation of a tiny MCP Events post office. */
import { randomBytes, randomUUID } from 'node:crypto';
import type { QuestSnapshot, QuestTracker } from './quest';

export const EVENT_NAMES = ['customer.status', 'station.status', 'office.incident'] as const;
export type OfficeEventName = (typeof EVENT_NAMES)[number];
export type StationKind = 'scale' | 'press' | 'chute';
export type StationStatus = 'idle' | 'processing' | 'ready' | 'jammed';
export type Happening = 'goose' | 'rush' | 'rain' | 'flicker' | 'knock';
export type EventTrigger =
  | { event: 'customer.status'; kind: 'arrived' | 'grumbling' | 'left' }
  | { event: 'station.status'; kind: 'ready' | 'jammed'; station?: string }
  | { event: 'office.incident'; kind: Exclude<Happening, 'knock'> | 'moths' };

export interface MailItem {
  id: string;
  name: string;
  station: StationKind;
  process_s: number;
  jam_s: number | null;
  icon: string;
}

export const ITEMS: readonly MailItem[] = [
  { id: 'postcard', name: 'Star Postcard', station: 'scale', process_s: 8, jam_s: null, icon: '✉' },
  { id: 'airmail', name: 'Orbit Letter', station: 'press', process_s: 15, jam_s: 30, icon: '⌁' },
  { id: 'parcel', name: 'Cargo Cube', station: 'press', process_s: 18, jam_s: 30, icon: '▣' },
  { id: 'webhook_gram', name: 'Webhook Zap-Gram', station: 'press', process_s: 20, jam_s: 30, icon: '⚡' },
  { id: 'collection_crate', name: 'API Crate', station: 'press', process_s: 30, jam_s: 30, icon: '▤' },
  { id: 'express_tube', name: 'Rocket Capsule', station: 'chute', process_s: 25, jam_s: 30, icon: '↗' },
] as const;

export interface Customer {
  id: string;
  item: string;
  itemName: string;
  arrivedAt: number;
  patienceSeconds: number;
  maxPatienceSeconds: number;
  mood: 'happy' | 'waiting' | 'grumbling';
  name: string;
  color: string;
  accessory: string;
}
export interface Station {
  id: string;
  kind: StationKind;
  status: StationStatus;
  item: string | null;
  customerId: string | null;
  startedAt: number | null;
  readyAt: number | null;
  remainingSeconds: number;
  jamRemainingSeconds: number | null;
}
export interface Score { dispatched: number; coins: number; leftWaiting: number; deadLettered: number }
export interface OfficeEvent {
  id: string;
  cursor: number;
  deliveryCursor?: number;
  name: OfficeEventName;
  room: string;
  time: number;
  data: Record<string, unknown>;
}
export interface WireEntry {
  cursor: number;
  time: number;
  direction: string;
  method: string;
  summary: string;
  quiet?: boolean;
  payload?: unknown;
  [key: string]: unknown;
}
interface DeliveryStats {
  pushed: number;
  polled: number;
  cursor: string;
}
export interface Activity {
  id: number;
  time: number;
  category: 'customer' | 'clerk' | 'timer' | 'street';
  text: string;
  chip?: string;
  label?: string;
}
export interface OfficeSnapshot {
  room: string;
  boot: string;
  open: boolean;
  night: 'late' | 'unwatched' | null;
  streams: number;
  standIn: boolean;
  standInRemainingMs?: number;
  clerks: number;
  createdAt: number;
  expiresAt: number;
  remainingMs: number;
  customers: Customer[];
  stations: Station[];
  score: Score;
  pile: number;
  moths: boolean;
  menu: readonly MailItem[];
  heard: { text: string; customerId: string | null; time: number }[];
  events: OfficeEvent[];
  wireLog: WireEntry[];
  activity: Activity[];
  rain: boolean;
  flicker: boolean;
  subscriptions?: {name: OfficeEventName; streams: number; webhooks: number; pushed: number; polled: number; cursor: string | null}[];
  cursor: number;
  quest?: QuestSnapshot;
}

interface WaitingCustomer extends Customer {
  patienceUntil: number;
  grumbled: boolean;
  cheeredUntil: number;
}

const STATION_SEEDS: { id: string; kind: StationKind }[] = [
  { id: 'scale', kind: 'scale' }, { id: 'press-1', kind: 'press' },
  { id: 'press-2', kind: 'press' }, { id: 'chute', kind: 'chute' },
];
const STATION_NAMES: Record<string, string> = {
  scale: 'Zero-G Scale', 'press-1': 'Stamper 1', 'press-2': 'Stamper 2', chute: 'Rocket Chute',
};
const CUSTOMER_PROFILES = [
  { name: 'Mint', accessory: 'alien', color: '#77e6aa' },
  { name: 'Relay', accessory: 'robot', color: '#70bcc3' },
  { name: 'Cooper', accessory: 'dog', color: '#edb36f' },
  { name: 'Nova', accessory: 'explorer', color: '#a986e2' },
] as const;
const CUSTOMER_ABOUT: Record<string, string> = {
  Mint: 'A traveler from the outer orbit.',
  Relay: 'A courier robot.',
  Cooper: 'A dog with mail to send.',
  Nova: 'An explorer between missions.',
};
const ORBIT_NAMES = ['orbit', 'lunar', 'solar', 'astro', 'nova', 'stellar', 'comet'];
const MAIL_NAMES = ['parcel', 'stamp', 'airmail', 'chute', 'packet', 'postcard'];
const maxHistory = 300;
const eventHistory = 200;
const customerSpots = 4;
const startingPatience = 150;
const grumblePatience = 40;
const clerkLeaseMs = 90_000;
const clerkNearbyMs = 20_000;
const firstArrivalMs = 5_000;
const unwatchedMs = 30 * 60_000;
const shiftLimitMs = 2 * 60 * 60_000;
const flickerDurationMs = 2_800;
const flickerDelayMs = 5_000;
const clone = <T>(value: T): T => structuredClone(value);
const legacyItemNames: Record<string, string> = {
  'airmail letter': 'airmail', 'brown parcel': 'parcel', 'webhook-gram': 'webhook_gram',
  'collection crate': 'collection_crate', 'express tube': 'express_tube',
};
const itemById = (id: string) => ITEMS.find(item => item.id === id || item.name === id || item.id === legacyItemNames[id]);
const remainingSeconds = (until: number, now: number): number => Math.max(0, Math.ceil((until - now) / 1000));

function publicCustomer({ patienceUntil: _patienceUntil, grumbled: _grumbled, cheeredUntil: _cheeredUntil, ...customer }: WaitingCustomer): Customer {
  return customer;
}

export class Room {
  readonly slug: string;
  readonly createdAt: number;
  readonly #lifetimeMs: number;
  readonly instance = randomBytes(4).toString('hex');
  expiresAt: number;
  readonly #now: () => number;
  #lastTick: number;
  #advancing = false;
  #nextArrival = Infinity;
  #nextHappening = Infinity;
  #openedAt = Infinity;
  #watchedAt: number;
  #customerCounter = 0;
  #eventCursor = 0;
  #occurrenceCount = 0;
  #deliveryCursors = new Map<OfficeEventName, number>();
  #deliveryHistory = new Map<OfficeEventName, OfficeEvent[]>();
  #wireCursor = 0;
  #activityCursor = 0;
  #presenceCounter = 0;
  #clerkUntil = -Infinity;
  #streamIds = new Map<string, { event: OfficeEventName | undefined; clerk: string }>();
  #clerkIds = new Set<string>();
  #listeners = new Set<(event: OfficeEvent) => void>();
  #customers: WaitingCustomer[] = [];
  #reassured = new Set<string>();
  #stations: Station[] = [];
  #processingDeadlines = new Map<string, number>();
  #score: Score = { dispatched: 0, coins: 0, leftWaiting: 0, deadLettered: 0 };
  #heard: { text: string; customerId: string | null; time: number }[] = [];
  #events: OfficeEvent[] = [];
  #wireLog: WireEntry[] = [];
  #delivery = new Map<OfficeEventName, Pick<DeliveryStats, 'pushed' | 'polled'>>();
  #activity: Activity[] = [];
  #night: OfficeSnapshot['night'] = null;
  #rainUntil = -Infinity;
  #moths = false;
  flickerUntil = -Infinity;
  standIn = false;
  quest?: QuestTracker;

  constructor(slug: string, now: () => number = Date.now, lifetimeMs = 4 * 60 * 60_000) {
    this.slug = slug;
    this.#now = now;
    this.createdAt = now();
    this.#lifetimeMs = lifetimeMs;
    this.expiresAt = this.createdAt + lifetimeMs;
    this.#lastTick = this.createdAt;
    this.#watchedAt = this.createdAt;
    this.#resetStations();
    this.#activityLine('street', 'Room created');
  }
  get streams(): number { return this.#streamIds.size; }
  streamCount(event: OfficeEventName): number {
    return [...this.#streamIds.values()].filter(stream => stream.event === undefined || stream.event === event).length;
  }
  get clerks(): number {
    const connected = new Set([...this.#clerkIds, ...Array.from(this.#streamIds.values(), stream => stream.clerk)]).size;
    return connected || Number(this.#time() < this.#clerkUntil);
  }
  get open(): boolean { return this.#isOpenAt(this.#time()); }
  get cursor(): number { return this.#eventCursor; }
  get rain(): boolean { return this.#time() < this.#rainUntil; }

  #time(): number { return this.#advancing ? this.#lastTick : Math.max(this.#lastTick, this.#now()); }
  #isOpenAt(time: number): boolean {
    return !this.#night && time < this.expiresAt && (this.streams > 0 || this.#clerkIds.size > 0 || time < this.#clerkUntil);
  }
  #resetStations(): void {
    this.#processingDeadlines.clear();
    this.#stations = STATION_SEEDS.map(({ id, kind }) => ({ id, kind, status: 'idle', item: null,
      customerId: null, startedAt: null, readyAt: null, remainingSeconds: 0, jamRemainingSeconds: null }));
  }
  #activityLine(category: Activity['category'], text: string, chip?: string, label?: string): void {
    this.#activity.unshift({ id: ++this.#activityCursor, time: this.#lastTick, category, text, chip, label });
    this.#activity.length = Math.min(this.#activity.length, maxHistory);
  }
  #emit(name: OfficeEventName, data: OfficeEvent['data'], time = this.#lastTick, deliver = true): void {
    const cursor = ++this.#eventCursor;
    const deliveryCursor = deliver ? this.deliveryCursor(name) + 1 : undefined;
    if (deliveryCursor !== undefined) this.#deliveryCursors.set(name, deliveryCursor);
    const id = deliver ? `ev-${this.instance}-${++this.#occurrenceCount}` : `scene-${this.instance}-${cursor}`;
    const event: OfficeEvent = { id, cursor, deliveryCursor, name, room: this.slug, time, data };
    if (deliver) {
      const history = this.#deliveryHistory.get(name) ?? [];
      history.push(event);
      if (history.length > eventHistory) history.shift();
      this.#deliveryHistory.set(name, history);
    }
    this.#events.push(event);
    if (this.#events.length > maxHistory) this.#events.shift();
    for (const listener of this.#listeners) listener(clone(event));
  }
  deliveryCursor(name: OfficeEventName): number { return this.#deliveryCursors.get(name) ?? 0; }
  deliveryHistory(name: OfficeEventName): OfficeEvent[] {
    this.tick();
    return clone(this.#deliveryHistory.get(name) ?? []);
  }
  subscribe(listener: (event: OfficeEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  onEvent(listener: (event: OfficeEvent) => void): () => void { return this.subscribe(listener); }
  eventsSince(cursor = 0): { events: OfficeEvent[]; cursor: number } {
    this.tick();
    return { events: clone(this.#events.filter(e => e.cursor > Number(cursor || 0))), cursor: this.#eventCursor };
  }
  /** Wall-clock time of the last request an MCP client sent to this room, used to tell whether a client is still connected. */
  lastClientRequestAt = 0;
  wire(entry: Omit<WireEntry, 'cursor' | 'time'> & Partial<Pick<WireEntry, 'time'>>): WireEntry {
    if (entry.direction === 'in' && /^(tools\/call|events\/(list|poll|stream|subscribe|unsubscribe))$/.test(String(entry.method))) this.lastClientRequestAt = Date.now();
    const record = { quiet: false, ...clone(entry), cursor: ++this.#wireCursor, time: entry.time ?? this.#time() } as WireEntry;
    this.#wireLog.unshift(record);
    this.#wireLog.length = Math.min(this.#wireLog.length, maxHistory);
    return clone(record);
  }
  addWire(entry: Omit<WireEntry, 'cursor' | 'time'> & Partial<Pick<WireEntry, 'time'>>): WireEntry { return this.wire(entry); }
  wireSince(cursor = 0): { entries: WireEntry[]; cursor: number } {
    return { entries: clone(this.#wireLog.filter(e => e.cursor > Number(cursor || 0)).reverse()), cursor: this.#wireCursor };
  }
  deliveryStats(name: OfficeEventName): DeliveryStats {
    return { ...(this.#delivery.get(name) ?? { pushed: 0, polled: 0 }), cursor: `${this.instance}:${this.deliveryCursor(name)}` };
  }
  recordDelivery(name: OfficeEventName, mode: 'pushed' | 'polled', count: number): void {
    const stats = this.#delivery.get(name) ?? { pushed: 0, polled: 0 };
    stats[mode] += count;
    this.#delivery.set(name, stats);
  }
  markClerk(): void {
    this.tick();
    const wasOpen = this.open;
    this.#clerkUntil = this.#lastTick + clerkLeaseMs;
    if (!wasOpen && this.open) {
      this.#scheduleFirstArrival();
      this.#activityLine('clerk', 'Clerk on duty');
    }
  }
  addClerk(id = this.#presenceId('clerk')): string {
    this.tick();
    if (this.#clerkIds.has(id)) return id;
    const wasOpen = this.open;
    this.#clerkIds.add(id);
    if (!wasOpen && this.open) this.#scheduleFirstArrival();
    this.#activityLine('clerk', this.clerks > 1 ? 'Another clerk joined' : 'Clerk on duty');
    return id;
  }
  removeClerk(id: string): void {
    this.tick();
    const wasOpen = this.open;
    if (this.#clerkIds.delete(id) && wasOpen && !this.open) this.#noteClosed();
  }
  streamOpened(event: OfficeEventName, clerk?: string): string;
  streamOpened(id?: string): string;
  streamOpened(eventOrId?: string, clerk?: string): string {
    this.tick();
    const event = EVENT_NAMES.find(name => name === eventOrId);
    const id = !event && eventOrId ? eventOrId : this.#presenceId('stream');
    if (this.#streamIds.has(id)) return id;
    const wasOpen = this.open;
    this.#streamIds.set(id, { event, clerk: clerk ?? id });
    if (!wasOpen && this.open) this.#scheduleFirstArrival();
    this.#activityLine('clerk', 'A clerk opened a push stream.', 'events/stream', event ?? 'Stream opened');
    return id;
  }
  streamClosed(id: string): void {
    this.tick();
    const wasOpen = this.open;
    if (!this.#streamIds.delete(id)) return;
    if (wasOpen) this.#clerkUntil = this.#lastTick + clerkLeaseMs;
    this.#activityLine('clerk', 'A push stream closed.', 'events/stream', 'Stream closed');
    if (wasOpen && !this.open) this.#noteClosed();
  }
  #presenceId(kind: 'clerk' | 'stream'): string {
    let id: string;
    do { id = `${kind}-${++this.#presenceCounter}`; } while (this.#clerkIds.has(id) || this.#streamIds.has(id));
    return id;
  }
  #scheduleFirstArrival(): void {
    this.#openedAt = this.#lastTick;
    this.#nextArrival = this.#lastTick + firstArrivalMs;
    this.#scheduleHappening();
  }
  #scheduleHappening(): void {
    this.#nextHappening = this.#lastTick + 180_000 + Math.random() * 120_000;
  }
  watch(): OfficeSnapshot {
    this.tick();
    this.#watchedAt = this.#lastTick;
    if (this.#night === 'unwatched') this.reopen();
    return this.snapshot();
  }
  reopen(): void {
    this.tick();
    const wasOpen = this.open;
    this.#night = null;
    if (!wasOpen && this.open) this.#scheduleFirstArrival();
  }
  #noteClosed(): void {
    this.#nextArrival = this.#nextHappening = Infinity;
    this.#customers = [];
    this.#reassured.clear();
    this.#resetStations();
    this.#activityLine('street', 'Counter CLOSED');
  }
  #closeForNight(reason: NonNullable<OfficeSnapshot['night']>): void {
    this.#night = reason;
    this.#emit('office.incident', {
      kind: 'closing',
      detail: reason === 'late' ? 'The postal shift is over. The counter is closed.' : 'The counter closed after going unwatched.',
    });
  }
  addCustomer(itemId?: string): Customer {
    this.tick();
    return this.#addCustomer(itemId);
  }
  #addCustomer(itemId?: string, preferredProfile?: (typeof CUSTOMER_PROFILES)[number]): Customer {
    const item = itemById(itemId ?? ITEMS[this.#customerCounter % ITEMS.length].id);
    if (!item) throw new Error(`Unknown mail item: ${itemId}`);
    if (this.#customers.length >= customerSpots) throw new Error('All four counter spots are occupied.');
    const index = this.#customerCounter++;
    const time = this.#lastTick;
    const profile = preferredProfile ?? CUSTOMER_PROFILES
      .map((_, offset) => CUSTOMER_PROFILES[(index + offset) % CUSTOMER_PROFILES.length])
      .find(candidate => !this.#customers.some(customer => customer.name === candidate.name))!;
    const customer: WaitingCustomer = {
      id: `c${index + 1}`, item: item.id, itemName: item.name, arrivedAt: time,
      patienceSeconds: startingPatience, maxPatienceSeconds: startingPatience, mood: 'waiting',
      patienceUntil: time + startingPatience * 1000,
      grumbled: false, cheeredUntil: -Infinity,
      ...profile,
    };
    this.#customers.push(customer);
    this.#activityLine('customer', `${customer.id} docked with ${item.name}.`, 'customer.status', `Arrived · ${profile.name}`);
    this.#emit('customer.status', {
      kind: 'arrived', customer: publicCustomer(customer), customer_id: customer.id,
      name: customer.name, item: item.id, patience_s: customer.patienceSeconds, about: CUSTOMER_ABOUT[customer.name],
    }, time);
    return publicCustomer(customer);
  }
  summonCooper(): Customer {
    this.reopen();
    this.markClerk();
    const profile = CUSTOMER_PROFILES.find(entry => entry.name === 'Cooper')!;
    const cooper = this.#customers.find(customer => customer.name === profile.name);
    if (cooper) this.#removeCustomer(cooper);
    return this.#addCustomer('postcard', profile);
  }

  startJamDrill(): void {
    this.reopen();
    this.markClerk();
    if (!this.#customers.length) this.summonCooper();
    const customer = this.#customers[0];
    this.#reassured.delete(customer.id);
    this.#grumble(customer);
    this.#adjustPatience(customer, 80_000);
    const presses = this.#stations.filter(entry => entry.kind === 'press');
    const station = presses.find(entry => entry.status === 'jammed') ?? presses[0];
    this.#triggerTimer(station, 'jammed');
  }

  #grumble(customer: WaitingCustomer) {
    customer.grumbled = false;
    customer.cheeredUntil = -Infinity;
    customer.patienceUntil = this.#lastTick + grumblePatience * 1000;
    this.#advanceCustomers();
  }

  arrive(itemId?: string): Customer { return this.addCustomer(itemId); }
  tick(now = this.#now()): void {
    if (this.#advancing || now <= this.#lastTick) return;
    this.#advancing = true;
    try {
      while (this.#lastTick < now) {
        const wasOpen = this.#isOpenAt(this.#lastTick);
        this.#lastTick = this.#nextDeadline(now, wasOpen);
        if (wasOpen) {
          if (this.#lastTick >= this.#watchedAt + unwatchedMs) this.#closeForNight('unwatched');
          else if (this.#lastTick >= Math.min(this.expiresAt, this.#openedAt + shiftLimitMs)) this.#closeForNight('late');
        }
        if (wasOpen && !this.open) this.#noteClosed();
        this.#advanceStations();
        this.#advanceCustomers();
        if (this.open && this.#lastTick >= this.#nextArrival) {
          const nearby = this.streams || this.#clerkIds.size || this.#lastTick < this.#clerkUntil - clerkLeaseMs + clerkNearbyMs;
          this.#nextArrival = this.#lastTick + (nearby ? 25_000 + Math.random() * 25_000 : 3_000);
          if (nearby && this.#customers.length < customerSpots) this.#addCustomer();
        }
        if (this.open && this.#lastTick >= this.#nextHappening) {
          this.#scheduleHappening();
          const incidents = ['goose', 'rain', 'flicker'] as const;
          const kind = incidents[Math.floor(Math.random() * incidents.length)];
          if (kind !== 'rain' || !this.rain) this.happening(kind);
        }
      }
    } finally {
      this.#advancing = false;
    }
  }
  #nextDeadline(target: number, open: boolean): number {
    let next = target;
    if (open) {
      next = Math.min(next, this.expiresAt, this.#nextArrival, this.#nextHappening,
        this.#watchedAt + unwatchedMs, this.#openedAt + shiftLimitMs);
      if (!this.streams && !this.#clerkIds.size) next = Math.min(next, this.#clerkUntil);
    }
    for (const station of this.#stations) {
      if (station.status !== 'processing' && station.status !== 'ready') continue;
      const item = itemById(station.item!)!;
      if (station.status === 'processing') next = Math.min(next, this.#processingDeadlines.get(station.id)!);
      else if (item.jam_s !== null) next = Math.min(next, station.readyAt! + item.jam_s * 1000);
    }
    for (const customer of this.#customers) {
      const deadline = customer.grumbled ? customer.patienceUntil : customer.patienceUntil - grumblePatience * 1000;
      next = Math.min(next, deadline);
      if (customer.cheeredUntil > this.#lastTick) next = Math.min(next, customer.cheeredUntil);
    }
    return Math.max(this.#lastTick, next);
  }
  #advanceStations(): void {
    const now = this.#lastTick;
    for (const station of this.#stations) {
      if (station.status === 'processing' && station.item && station.startedAt !== null) {
        const item = itemById(station.item)!;
        const readyAt = this.#processingDeadlines.get(station.id)!;
        station.remainingSeconds = remainingSeconds(readyAt, Math.max(now, this.flickerUntil));
        if (now >= readyAt) this.#finishStation(station, item, 'ready', readyAt);
      }
      if (station.status === 'ready' && station.item && station.readyAt !== null) {
        const item = itemById(station.item)!;
        if (item.jam_s !== null) {
          station.jamRemainingSeconds = remainingSeconds(station.readyAt + item.jam_s * 1000, now);
          if (station.jamRemainingSeconds <= 0) this.#finishStation(station, item, 'jammed', now);
        }
      }
    }
  }
  #finishStation(station: Station, item: MailItem, status: 'ready' | 'jammed', time: number): void {
    station.status = status;
    station.readyAt ??= time;
    station.remainingSeconds = 0;
    station.jamRemainingSeconds = status === 'ready' ? item.jam_s : 0;
    this.#processingDeadlines.delete(station.id);
    const text = status === 'ready' ? 'is ready' : 'jammed';
    const label = status === 'ready' ? 'Ready' : 'Jammed';
    this.#activityLine('timer', `${item.name} ${text} at ${station.id}!`, 'station.status', `${label} · ${STATION_NAMES[station.id]}`);
    this.#emit('station.status', { kind: status, station: station.id, item: item.id, customer_id: station.customerId });
  }
  #advanceCustomers(): void {
    const now = this.#lastTick;
    for (const customer of [...this.#customers]) {
      customer.patienceSeconds = remainingSeconds(customer.patienceUntil, now);
      const eventData = { customer_id: customer.id, name: customer.name, item: customer.item };
      if (customer.patienceUntil <= now && this.#customers.includes(customer)) {
        this.#removeCustomer(customer);
        this.#score.leftWaiting++;
        this.#activityLine('customer', `${customer.id} left with a grumbly hmph.`, 'left waiting');
        this.#emit('customer.status', { kind: 'left', ...eventData, customer: publicCustomer(customer) });
        continue;
      }
      if (customer.patienceSeconds <= grumblePatience && !customer.grumbled) {
        customer.grumbled = true;
        this.#activityLine('customer', `${customer.id} is getting impatient.`, 'customer.status', 'Low patience');
        this.#emit('customer.status', { kind: 'grumbling', ...eventData, patience_s: customer.patienceSeconds });
      }
      customer.mood = now < customer.cheeredUntil ? 'happy' : customer.grumbled ? 'grumbling' : 'waiting';
    }
  }
  #removeCustomer(customer: WaitingCustomer): void {
    this.#customers.splice(this.#customers.indexOf(customer), 1);
    this.#reassured.delete(customer.id);
    for (const station of this.#stations) {
      if (station.customerId === customer.id) station.customerId = null;
    }
  }
  snapshot(): OfficeSnapshot {
    this.tick();
    return clone({
      room: this.slug, boot: this.instance, open: this.open, night: this.#night, streams: this.streams, standIn: this.standIn, clerks: this.clerks,
      createdAt: this.createdAt, expiresAt: this.expiresAt, remainingMs: Math.max(0, this.expiresAt - this.#lastTick),
      customers: this.#customers.map(publicCustomer), stations: this.#stations, score: this.#score, pile: this.#score.deadLettered,
      moths: this.#moths, menu: ITEMS, heard: this.#heard,
      events: this.#events.slice(-30).reverse(), wireLog: this.#wireLog.slice(0, 60), activity: this.#activity.slice(0, 60),
      rain: this.rain, flicker: this.#lastTick < this.flickerUntil, cursor: this.#eventCursor,
      ...(this.quest && { quest: this.quest.snapshot() }),
    });
  }
  state(): OfficeSnapshot { return this.snapshot(); }
  look(): OfficeSnapshot & { raining: boolean; stats: Score } {
    this.markClerk();
    const state = this.snapshot();
    const heard = state.heard.filter(line => this.#lastTick - line.time < 90_000).slice(0, 6)
      .map(line => ({ ...line, seconds_ago: Math.round((this.#lastTick - line.time) / 1000) }));
    return { ...state, heard, raining: state.rain, stats: state.score };
  }
  stationStatus(id: unknown): StationStatus | undefined {
    this.tick();
    return this.#stations.find(station => station.id === id)?.status;
  }
  process(itemId: string): Station {
    this.markClerk();
    const item = itemById(itemId);
    if (!item) throw new Error(`Unknown mail item: ${itemId}`);
    if (this.#night) throw new Error('The post office is closed for the night.');
    const station = this.#stations.find(s => s.kind === item.station && s.status === 'idle');
    if (!station) throw new Error(`No free ${item.station} station for ${item.name}.`);
    this.#startStation(station, item);
    return clone(station);
  }
  #startStation(station: Station, item: MailItem): void {
    const busyIds = new Set(this.#stations.map(s => s.customerId));
    const customer = this.#customers.find(c => c.item === item.id && !busyIds.has(c.id));
    station.status = 'processing'; station.item = item.id; station.customerId = customer?.id ?? null;
    station.startedAt = this.#lastTick; station.readyAt = null;
    this.#processingDeadlines.set(station.id, this.#lastTick + item.process_s * 1000);
    station.remainingSeconds = item.process_s; station.jamRemainingSeconds = null;
    this.#activityLine('clerk', `${item.name} went onto ${station.id}.`, 'process()', `Sorting · ${STATION_NAMES[station.id]}`);
    this.#emit('station.status', { kind: 'processing', station: station.id, item: item.id }, this.#lastTick, false);
  }
  dispatch(customerId: string): {customer: Customer; item: string; station: string; tip: number; score: Score} {
    this.markClerk();
    const customer = this.#customers.find(c => c.id === customerId);
    if (!customer) throw new Error(`Customer ${customerId} is not waiting.`);
    const ready = this.#stations.filter(s => s.status === 'ready' && s.item === customer.item);
    const station = ready.find(s => s.customerId === customerId) ?? ready.find(s => s.customerId === null);
    if (!station) throw new Error(`No ready ${customer.itemName} for ${customerId}.`);
    const tip = 1 + Math.round(4 * Math.max(0, customer.patienceUntil - this.#lastTick) / (startingPatience * 1_000));
    const stationId = station.id;
    this.#removeCustomer(customer);
    this.#score.dispatched++; this.#score.coins += tip;
    this.#clearStation(station);
    this.#activityLine('clerk', `${customer.id}'s ${customer.itemName} dispatched! +${tip} star coins.`, 'dispatch()', `Dispatched · ${customer.name ?? customer.id}`);
    this.#emit('customer.status', { kind: 'dispatched', customer: publicCustomer(customer), customer_id: customerId, item: customer.item, station: stationId, tip }, this.#lastTick, false);
    return { customer: publicCustomer(customer), item: customer.item, station: stationId, tip, score: clone(this.#score) };
  }
  #clearStation(station: Station): void {
    this.#processingDeadlines.delete(station.id);
    station.status = 'idle'; station.item = null; station.customerId = null;
    station.startedAt = null; station.readyAt = null; station.remainingSeconds = 0; station.jamRemainingSeconds = null;
  }
  clear(stationId: string): {station: string; item: string; deadLettered: number; moths: boolean} {
    this.markClerk();
    const station = this.#stations.find(s => s.id === stationId);
    if (!station) throw new Error(`Unknown station: ${stationId}`);
    if (station.status === 'idle' || !station.item) throw new Error(`${stationId} is already clear.`);
    const item = station.item;
    this.#score.deadLettered++;
    this.#clearStation(station);
    this.#activityLine('clerk', `${item} went into the dead-letter airlock.`, 'clear()');
    this.#emit('station.status', { kind: 'cleared', station: stationId, item }, this.#lastTick, false);
    if (this.#score.deadLettered === 3) {
      this.#releaseMoths();
    }
    return { station: stationId, item, deadLettered: this.#score.deadLettered, moths: this.#moths };
  }
  #releaseMoths(): void {
    if (!this.#moths) for (const customer of this.#customers) this.#adjustPatience(customer, -15_000);
    this.#moths = true;
    const detail = 'Space moths fluttered out of the dead-letter airlock.';
    this.#activityLine('street', detail, 'office.incident', 'Space Moths');
    this.#emit('office.incident', { kind: 'moths', detail });
    this.#advanceCustomers();
  }
  #adjustPatience(customer: WaitingCustomer, changeMs: number): void {
    customer.patienceUntil += changeMs;
    customer.patienceSeconds = remainingSeconds(customer.patienceUntil, this.#lastTick);
  }
  say(text: string, customerId?: string | null): {text: string; customerId: string | null; time: number; soothed: boolean} {
    this.markClerk();
    const message = text.trim().replace(/\s+/g, ' ').slice(0, 140);
    if (!message) throw new Error('Say something aloud at the counter.');
    let soothed = false;
    if (customerId != null) {
      const customer = this.#customers.find(c => c.id === customerId);
      if (!customer) throw new Error(`Customer ${customerId} is not waiting.`);
      if (!this.#reassured.has(customerId)) {
        this.#reassured.add(customerId);
        this.#adjustPatience(customer, 15_000);
        customer.cheeredUntil = this.#lastTick + 8_000;
        customer.mood = 'happy';
        soothed = true;
      }
    }
    const line = { text: message, customerId: customerId ?? null, time: this.#lastTick };
    this.#heard.unshift(line); this.#heard.length = Math.min(this.#heard.length, 30);
    this.#activityLine('clerk', `“${message}”`, 'say()');
    this.#emit('customer.status', { kind: 'said' }, this.#lastTick, false);
    return { ...clone(line), soothed };
  }
  trigger(input: EventTrigger): string | undefined {
    this.tick();
    if (input.event === 'customer.status') {
      if (input.kind === 'arrived') {
        if (this.#customers.length >= customerSpots) return 'All four counter spots are occupied.';
        this.#addCustomer();
        return;
      }
      const customer = input.kind === 'grumbling' ? this.#customers.find(entry => !entry.grumbled)
        : this.#customers[0];
      if (!customer) return input.kind === 'grumbling' && this.#customers.length
        ? 'All waiting customers are already grumbling.' : 'Seat a customer first.';
      if (input.kind === 'grumbling') this.#grumble(customer);
      else {
        customer.cheeredUntil = -Infinity;
        customer.patienceUntil = this.#lastTick;
        this.#advanceCustomers();
      }
      return;
    }
    if (input.event === 'office.incident') {
      if (input.kind === 'moths') this.#releaseMoths();
      else this.happening(input.kind, true);
      return;
    }
    const station = input.station ? this.#stations.find(entry => entry.id === input.station)
      : (input.kind === 'jammed' ? this.#stations.find(entry => entry.status === 'ready' && entry.kind !== 'scale') : undefined)
        ?? this.#stations.find(entry => entry.status === 'processing' && (input.kind === 'ready' || entry.kind !== 'scale'))
        ?? this.#stations.find(entry => entry.status === 'idle' && entry.kind === 'press')
        ?? this.#stations.find(entry => entry.status === 'idle' && entry.kind === 'chute')
        ?? (input.kind === 'ready' ? this.#stations.find(entry => entry.status === 'idle') : undefined);
    if (!station) return 'No station is available for that timer event.';
    if (input.station && (input.kind === 'ready' ? station.status !== 'processing' : station.status !== 'ready')) {
      return 'The station timer has already moved on.';
    }
    this.#triggerTimer(station, input.kind);
  }
  #triggerTimer(station: Station, kind: 'ready' | 'jammed') {
    if (station.status === 'idle') this.#startStation(station, ITEMS.find(item => item.station === station.kind)!);
    this.#finishStation(station, itemById(station.item!)!, kind, this.#lastTick);
  }
  happening(kind: Happening | string, startRain = false): {kind: string; detail: string; state: OfficeSnapshot} {
    this.tick();
    let detail: string;
    let data: OfficeEvent['data'] = {};
    switch (kind) {
      case 'goose': {
        const candidates = this.#stations.filter(s => s.status === 'ready');
        const ready = candidates[Math.floor(Math.random() * candidates.length)];
        if (ready) {
          detail = `HONK! A space goose stole the ${ready.item} from ${ready.id}.`;
          data = { station: ready.id, item: ready.item, customer_id: ready.customerId };
          this.#clearStation(ready);
        } else detail = 'HONK! A space goose waddled across the counter.';
        break;
      }
      case 'rush': {
        detail = this.open ? 'Beep beep! The Express Mail Shuttle brought new customers.' : 'Beep beep! The Express Mail Shuttle flew past the counter.';
        if (this.open) {
          for (let i = 0; i < 3 && this.#customers.length < customerSpots; i++) this.#addCustomer();
        }
        break;
      }
      case 'rain': {
        const raining = this.rain;
        this.#rainUntil = raining && !startRain ? -Infinity : this.#lastTick + 25_000;
        if (this.rain && !raining) {
          for (const customer of this.#customers) this.#adjustPatience(customer, 30_000);
        }
        detail = this.rain ? 'Meteors streaked past the viewport.' : 'The meteor shower passed.';
        break;
      }
      case 'flicker': {
        const until = this.#lastTick + flickerDurationMs;
        for (const [stationId, deadline] of this.#processingDeadlines) {
          this.#processingDeadlines.set(stationId, deadline + flickerDelayMs);
        }
        this.flickerUntil = until;
        detail = 'BZZT! The cabin lights flickered.';
        break;
      }
      case 'knock':
        detail = this.open ? 'Ding! The counter bell rang.' : 'Knock knock! The counter is on standby.';
        data = { open: this.open };
        if (this.open && this.#customers.length < customerSpots) {
          this.#addCustomer();
        }
        break;
      default: throw new Error(`Unknown happening: ${kind}`);
    }
    const labels = {
      goose: 'Space Goose', rush: 'Mail Shuttle', rain: this.rain ? 'Meteor Rain' : 'Meteors cleared',
      flicker: 'Power Flicker', knock: this.open ? 'Bell rang' : 'Knock knock',
    };
    this.#activityLine('street', detail, 'office.incident', labels[kind]);
    this.#emit('office.incident', { kind, detail, ...data }, this.#lastTick, kind !== 'knock');
    return { kind, detail, state: this.snapshot() };
  }
  reset(): OfficeSnapshot {
    this.quest?.reset();
    this.#lastTick = this.#time();
    this.#customers = []; this.#score = { dispatched: 0, coins: 0, leftWaiting: 0, deadLettered: 0 };
    this.#heard = []; this.#reassured.clear(); this.#activity = [];
    this.expiresAt = this.#lastTick + this.#lifetimeMs;
    this.#nextArrival = Infinity;
    this.#night = null;
    if (this.open) this.#scheduleFirstArrival();
    this.#rainUntil = -Infinity; this.flickerUntil = -Infinity;
    this.#moths = false;
    this.#resetStations();
    this.#activityLine('street', 'A fresh postal shift began.', 'office.incident', 'Shift reset');
    this.#emit('office.incident', { kind: 'fresh_shift', detail: 'A fresh postal shift began. The counter is cleared.' });
    return this.snapshot();
  }
}

export class OfficeRegistry {
  readonly #rooms = new Map<string, Room>();
  readonly #now: () => number;
  readonly #random: () => number;
  #defaultSlug: string | null = null;
  constructor(now: () => number = Date.now, random: () => number = Math.random) { this.#now = now; this.#random = random; }
  #slug(): string {
    const orbit = ORBIT_NAMES[Math.floor(this.#random() * ORBIT_NAMES.length)];
    const mail = MAIL_NAMES[Math.floor(this.#random() * MAIL_NAMES.length)];
    const d = Math.floor(this.#random() * 90) + 10;
    return `${orbit}-${mail}-${d}`;
  }
  create(slug?: string): Room {
    let roomSlug = slug ?? this.#slug();
    if (!slug && this.#rooms.has(roomSlug)) roomSlug += '-' + randomUUID().slice(0, 8);
    if (roomSlug.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(roomSlug)) throw new Error('Room must be a lowercase hyphenated slug.');
    const existing = this.#rooms.get(roomSlug);
    if (existing) return existing;
    if (this.#rooms.size >= 200) throw new Error('All 200 room slots are occupied.');
    const room = new Room(roomSlug, this.#now);
    this.#rooms.set(roomSlug, room);
    this.#defaultSlug ??= roomSlug;
    return room;
  }
  get(slug?: string): Room { return this.create(slug ?? this.#defaultSlug ?? undefined); }
  defaultRoom(): Room { return this.get(); }
  list(): Room[] { return [...this.#rooms.values()]; }
}
