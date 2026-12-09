import type { Occurrence } from './events';
import type { WebhookExchange } from './webhooks';
import type { OfficeEvent, OfficeEventName, Station, StationStatus, WireEntry } from './office';

export type QuestMode = 'quest' | 'sandbox';
export type QuestDrill = 'summon-cooper' | 'goose-checkpoint' | 'jam-drill' | 'webhook-ping' | 'webhook-offline';

const missions = [
  { id: 'm1', title: 'Launch & Pin the App', rank: 'App Pilot', steps: [
    ['connect', 'Open the post office'],
    ['look', 'Check the counter'],
  ] },
  { id: 'm2', title: 'Wire Variables to Push', rank: 'Signal Listener', steps: [
    ['stream', 'Subscribe to customer.status'],
    ['arrived', 'Cooper’s arrival is pushed to you'],
  ] },
  { id: 'm3', title: 'Scripted Tool Loop', rank: 'Counter Clerk', steps: [
    ['poll', 'Poll station.status'],
    ['process', 'Process a customer’s order'],
    ['ready', 'A poll returns the ready event'],
    ['dispatch', 'Dispatch it for Star Coins'],
  ] },
  { id: 'm4', title: 'Cursor Time Travel', rank: 'Cursor Navigator', steps: [
    ['missed', 'A goose lands while you’re away'],
    ['replay', 'Poll from the cursor to replay it'],
  ] },
  { id: 'm5', title: 'Station Jam Drill', rank: 'Chaos Dispatcher', steps: [
    ['drill', 'A station jams and a customer grumbles'],
    ['say', 'Calm the customer'],
    ['clear', 'Clear the jammed station'],
  ] },
  { id: 'm6', title: 'Signed Webhooks Boss', rank: 'Galactic Postmaster', bonus: true, steps: [
    ['subscribe', 'The callback answers the signed challenge'],
    ['deliver', 'A signed event reaches the callback'],
    ['offline', 'An event arrives while Postman is disconnected'],
  ] },
] as const;

export type MissionId = (typeof missions)[number]['id'];
export type QuestAction =
  | { action: 'mode'; mode: QuestMode }
  | { action: 'select'; mission: MissionId }
  | { action: 'drill'; drill: QuestDrill }
  | { action: 'skip-bonus' | 'reset' | 'dev-skip' }
  | { action: 'dismiss-feedback'; id: number };

export interface GuardFeedback {
  id: number;
  time: number;
  title: string;
  message: string;
  wireCursor?: number;
}

export interface QuestSnapshot {
  mode: QuestMode;
  activeMissionId: MissionId;
  selectedMissionId: MissionId;
  rank: string;
  completedCount: number;
  totalCount: number;
  graduated: boolean;
  bonusSkipped: boolean;
  missions: {
    id: MissionId;
    index: number;
    title: string;
    rank: string;
    status: 'locked' | 'active' | 'completed' | 'skipped';
    steps: { id: string; label: string; done: boolean }[];
    wireMethodHint?: { cursor: number; method: string };
    checkpointCursor?: string;
    webhookLog?: (WebhookExchange & { time: number })[];
    offlineFiresAt?: number;
    bonus?: boolean;
  }[];
  guardFeedback: GuardFeedback | null;
  /** True on a dev server, where the app offers a shortcut to the last mission. */
  dev: boolean;
  totals: { coins: number; pushed: number; polled: number; webhooked: number };
}

type ToolOutcome =
  | { value: unknown; before?: StationStatus; timerPosition: number }
  | { error: string };

export class QuestTracker {
  mode: QuestMode = 'quest';
  dev = false;
  private selected: MissionId = 'm1';
  private activeIndex = 0;
  private skipped = false;
  private readonly progress = new Map<MissionId, Set<string>>();
  private readonly evidence = new Map<MissionId, { cursor: number; method: string }>();
  private feedback: GuardFeedback | null = null;
  private feedbackId = 0;
  private processed?: { station: Station; after: number; ready: boolean; readyEventId?: string };
  private checkpoint?: { cursor: string; eventId: string };
  private grumbled = false;
  private jammed = false;
  private readonly webhookIds = new Set<string>();
  private webhookLog: (WebhookExchange & { time: number })[] = [];
  private offline?: { firesAt: number; connected?: boolean };
  private totals = { coins: 0, pushed: 0, polled: 0, webhooked: 0 };

  get activeMissionId() { return missions[Math.min(this.activeIndex, missions.length - 1)].id; }
  private get graduated() { return this.skipped || this.activeIndex === missions.length; }
  private at(id: MissionId) { return this.mode === 'quest' && !this.graduated && this.activeMissionId === id; }

  snapshot(): QuestSnapshot {
    const completed = this.activeIndex;
    return {
      mode: this.mode, activeMissionId: this.activeMissionId, selectedMissionId: this.selected,
      rank: completed ? missions[completed - 1].rank : 'Mail Cadet',
      completedCount: completed, totalCount: missions.length,
      graduated: this.graduated, bonusSkipped: this.skipped,
      missions: missions.map((mission, index) => ({
        id: mission.id, index: index + 1, title: mission.title, rank: mission.rank,
        status: mission.id === 'm6' && this.skipped ? 'skipped'
          : index < completed ? 'completed' : index === completed ? 'active' : 'locked',
        steps: mission.steps.map(([id, label]) => ({ id, label, done: this.has(mission.id, id) })),
        wireMethodHint: this.evidence.get(mission.id),
        ...(mission.id === 'm4' && { checkpointCursor: this.checkpoint?.cursor }),
        ...(mission.id === 'm6' && {
          webhookLog: this.webhookLog.map(entry => ({ ...entry })),
          offlineFiresAt: this.offline && this.offline.connected === undefined ? this.offline.firesAt : undefined,
        }),
        ...('bonus' in mission && { bonus: true }),
      })),
      guardFeedback: this.feedback, dev: this.dev, totals: { ...this.totals },
    };
  }

  setMode(mode: QuestMode) {
    this.mode = mode;
    this.feedback = null;
  }

  select(id: MissionId) {
    const index = missions.findIndex(mission => mission.id === id);
    if (index < 0 || index > this.activeIndex) return false;
    this.selected = id;
    return true;
  }

  /** Dev only: mark every mission before the last one complete, to test the webhook mission quickly. */
  devSkip() {
    const last = missions.length - 1;
    for (const mission of missions.slice(0, last)) this.progress.set(mission.id, new Set(mission.steps.map(([id]) => id)));
    this.activeIndex = last;
    this.skipped = false;
    this.selected = missions[last].id;
    this.feedback = null;
  }

  skipBonus() {
    if (!this.at('m6')) return false;
    this.skipped = true;
    this.selected = 'm6';
    this.feedback = null;
    return true;
  }

  reset() {
    this.selected = 'm1';
    this.activeIndex = 0;
    this.skipped = false;
    this.progress.clear();
    this.evidence.clear();
    this.feedback = null;
    this.processed = undefined;
    this.checkpoint = undefined;
    this.grumbled = false;
    this.jammed = false;
    this.webhookIds.clear();
    this.webhookLog = [];
    this.offline = undefined;
    this.totals = { coins: 0, pushed: 0, polled: 0, webhooked: 0 };
  }

  dismissFeedback(id: number) {
    if (this.feedback?.id === id) this.feedback = null;
  }

  private has(id: MissionId, step: string) {
    return this.progress.get(id)?.has(step) ?? false;
  }

  private mark(id: MissionId, step: string, wire: WireEntry) {
    if (!this.at(id) || this.has(id, step)) return;
    const done = this.progress.get(id) ?? new Set<string>();
    done.add(step);
    this.progress.set(id, done);
    this.evidence.set(id, { cursor: wire.cursor, method: wire.method });
    this.feedback = null;
    if (missions[this.activeIndex].steps.every(([key]) => done.has(key))) this.activeIndex++;
  }

  private hint(wire: WireEntry, title: string, message: string) {
    if (this.mode !== 'quest' || this.graduated) return;
    this.feedback = { id: ++this.feedbackId, time: wire.time, title, message, wireCursor: wire.cursor };
  }

  onOpenPostOffice(wire: WireEntry) { this.mark('m1', 'connect', wire); }

  onEventsList(scoped: boolean, wire: WireEntry) {
    if (scoped) this.mark('m1', 'connect', wire);
  }

  onToolResult(name: string, args: Record<string, unknown>, outcome: ToolOutcome, wire: WireEntry) {
    if ('error' in outcome) {
      if (name === 'dispatch' && /^No ready /.test(outcome.error)) {
        this.hint(wire, 'The order isn’t ready yet', 'Wait for an events / station.status row with state ready and station {{office_order_station}}, then run the Hand over a ready order tool with customer_id = {{office_order_customer_id}}. Use the customer from Start sorting an order, not from Check the counter.');
      }
      if (name === 'dispatch' && / is not waiting\.$/.test(outcome.error) && this.at('m3')) {
        this.hint(wire, 'That customer isn’t waiting', 'Use customer_id = {{office_order_customer_id}}, saved when you started sorting. If that customer left, run the Check the counter tool and start sorting a new order.');
      }
      if (name === 'process' && /^(Unknown mail item|No free )/.test(outcome.error)) {
        this.hint(wire, 'Check the sorting station', 'Run the Check the counter tool with room = {{office_room}}. It refreshes {{office_item}} and saves any jammed station as {{office_jammed_station}}. If the matching station is jammed, run the Clear a jammed station tool with room = {{office_room}} and station = {{office_jammed_station}}. Then run the Start sorting an order tool again.');
      }
      if (name === 'clear' && /is already clear\.$/.test(outcome.error) && this.at('m5')) {
        this.hint(wire, 'That station is idle', 'Click Start Jam Drill, then run the Check the counter tool to save {{office_jammed_station}} before clearing.');
      }
      return;
    }
    const value = outcome.value as Record<string, unknown>;
    if (name === 'look') this.mark('m1', 'look', wire);
    if (name === 'process' && this.at('m3')) {
      if (typeof value.customerId === 'string') {
        this.processed = { station: value as unknown as Station, after: outcome.timerPosition, ready: false };
        this.mark('m3', 'process', wire);
      } else {
        this.hint(wire, 'Nobody ordered that item', 'Run the Check the counter tool to save a waiting customer’s order as {{office_item}}, then start sorting that item. The item you sorted is still on the station; clear it with the Clear a jammed station tool if you need the space.');
      }
    }
    if (name === 'dispatch') {
      if (this.mode === 'quest' && !this.graduated && typeof value.tip === 'number') this.totals.coins += value.tip;
      if (this.processed?.ready && value.station === this.processed.station.id && value.item === this.processed.station.item) {
        this.mark('m3', 'dispatch', wire);
      }
    }
    if (name === 'say' && this.at('m5')) {
      if (!args.customer_id) {
        this.hint(wire, 'Address the waiting customer', 'Set room to {{office_room}} and customer_id to {{office_customer_id}} in the Talk to a customer tool. Only speaking to a customer directly calms them.');
      }
      if (this.has('m5', 'drill') && value.soothed === true) this.mark('m5', 'say', wire);
    }
    if (name === 'clear' && this.has('m5', 'drill') && outcome.before === 'jammed') {
      this.mark('m5', 'clear', wire);
    }
  }

  onStreamOpened(name: OfficeEventName, wire: WireEntry) {
    if (name === 'customer.status') this.mark('m2', 'stream', wire);
    if (name === 'station.status' && this.at('m3') && !this.has('m3', 'poll')) {
      this.hint(wire, 'Mission 3 uses poll', 'In Message → Events → station.status, set delivery to poll, then click Subscribe. Mission 2 already covered push.');
    }
  }

  onEventPushed(event: Occurrence, _position: number, wire: WireEntry) {
    if (this.mode === 'quest' && !this.graduated) this.totals.pushed++;
    if (event.name === 'customer.status') this.mark('m2', 'stream', wire);
    // Only Cooper's arrival counts: other customers dock on their own and would tick the step before the drill.
    if (event.name === 'customer.status' && event.data.kind === 'arrived' && event.data.name === 'Cooper') this.mark('m2', 'arrived', wire);
  }

  wantsCheckpoint() { return this.at('m4') && !this.has('m4', 'missed'); }
  captureCheckpoint(cursor: string, eventId: string, wire: WireEntry) {
    if (!this.at('m4')) return;
    this.checkpoint = { cursor, eventId };
    this.mark('m4', 'missed', wire);
  }

  onPollResult(name: OfficeEventName, requested: string | null | undefined, page: { events: Occurrence[]; truncated: boolean }, wire: WireEntry) {
    if (this.mode === 'quest' && !this.graduated) this.totals.polled += page.events.length;
    if (name === 'station.status' && this.at('m3')) {
      this.mark('m3', 'poll', wire);
      const order = this.processed;
      if (order?.readyEventId && page.events.some(event => event.eventId === order.readyEventId)) {
        order.ready = true;
        this.mark('m3', 'ready', wire);
      }
    }
    if (name !== 'office.incident' || !this.at('m4')) return;
    const checkpoint = this.checkpoint;
    if (checkpoint && requested && !page.truncated && page.events.some(event => event.eventId === checkpoint.eventId)) {
      this.mark('m4', 'replay', wire);
    } else {
      this.hint(wire, 'Start from the checkpoint', 'Click Trigger Space Goose, then copy the cursor shown in step 3 and paste it into Subscription options → cursor.');
    }
  }

  onOfficeEvent(event: OfficeEvent, evidence: () => WireEntry) {
    // Remember which station.status event means this order is ready; a later poll has to return it.
    const order = this.processed;
    if (this.at('m3') && order && !order.readyEventId && event.name === 'station.status' && event.data.kind === 'ready' &&
        (event.deliveryCursor ?? 0) > order.after && event.data.station === order.station.id && event.data.item === order.station.item) {
      order.readyEventId = event.id;
    }
    if (this.at('m3') && order && event.name === 'station.status' && event.data.kind === 'jammed' && event.data.station === order.station.id) {
      const wire = evidence();
      this.hint(wire, 'Your order jammed', 'A ready order jams if it waits 30 seconds. Run the Clear a jammed station tool with room = {{office_room}} and station = {{office_order_station}}, then start sorting the order again.');
    }
    if (!this.at('m5')) return;
    if (event.name === 'customer.status' && event.data.kind === 'grumbling') this.grumbled = true;
    if (event.name === 'station.status' && event.data.kind === 'jammed') this.jammed = true;
    if (this.grumbled && this.jammed && !this.has('m5', 'drill')) this.mark('m5', 'drill', evidence());
  }

  onWebhookSubscribed(id: string, wire: WireEntry) {
    if (!this.at('m6')) return;
    this.webhookIds.add(id);
    this.mark('m6', 'subscribe', wire);
  }

  onWebhookDelivered(id: string, wire: WireEntry) {
    if (this.mode === 'quest' && !this.graduated) this.totals.webhooked++;
    if (!this.webhookIds.has(id)) return;
    this.mark('m6', 'deliver', wire);
    if (this.offline?.connected === false) {
      this.offline = undefined;
      this.mark('m6', 'offline', wire);
    }
  }

  /** Keeps the last few HTTP exchanges with this room's callbacks for the Mission 6 Webhook log. */
  onWebhookExchange(exchange: WebhookExchange) {
    if (this.mode !== 'quest') return;
    this.webhookLog = [{ ...exchange, time: Date.now() }, ...this.webhookLog].slice(0, 8);
  }

  onWebhookUnsubscribed(id: string) {
    this.webhookIds.delete(id);
  }

  onUnsubscribeMissing(wire: WireEntry) {
    if (!this.at('m6')) return;
    this.hint(wire, 'Nothing to unsubscribe', 'The server has no webhook subscription for that callback any more. It may have expired at refreshBefore, so you can go straight to subscribing with webhook.');
  }

  onChallengeFailed(wire: WireEntry) {
    if (!this.at('m6')) return;
    this.hint(wire, 'The callback didn’t answer the challenge', 'The server sent a signed challenge and didn’t get it back, so it refused the subscription. Leave url empty so Postman Desktop provides a callback that answers it. A custom URL has to reply with {"challenge": "<the value it received>"}.');
  }

  /** Mission 6 fires an event after a delay so the player can disconnect first. */
  armOffline(firesAt: number) {
    if (!this.at('m6')) return false;
    this.offline = { firesAt };
    return true;
  }

  offlineFired(connected: boolean, subscribed: boolean, wire: WireEntry) {
    if (!this.at('m6') || !this.offline) return;
    if (!subscribed) {
      this.offline = undefined;
      this.hint(wire, 'No webhook subscription was active', 'The event fired, but nothing was sent because the webhook subscription was gone. It ends when you unsubscribe or when refreshBefore passes. Reconnect, subscribe to office.incident with webhook again, and retry.');
    } else if (connected) {
      this.offline = undefined;
      this.hint(wire, 'Postman was still connected', 'The event fired while Postman was still sending MCP requests. Click Fire in 10 seconds, then click Disconnect in Postman before the 10 seconds are up.');
    } else {
      this.offline.connected = false;
    }
  }

  onEventError(wire: WireEntry) {
    this.hint(wire, 'Check the room filter', 'In Arguments, set room to {{office_filter_room}} and subscription_key to {{office_subscription_key}}. Variables empty? Run the Start a post office shift tool with room set to the room code shown at the top of this app, so the After response script saves them with pm.collectionVariables. Leaving room empty would start a new room.');
  }
}
