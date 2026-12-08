import type { Occurrence } from './events';
import type { OfficeEvent, OfficeEventName, Station, StationStatus, WireEntry } from './office';

export type QuestMode = 'quest' | 'sandbox';
export type QuestDrill = 'summon-cooper' | 'goose-checkpoint' | 'jam-drill' | 'webhook-ping';

const missions = [
  { id: 'm1', title: 'Launch & Pin the App', rank: 'App Pilot', steps: [
    ['connect', 'Run open_post_office or list Events on the room endpoint'],
    ['look', 'Run look to open the counter'],
  ] },
  { id: 'm2', title: 'Wire Variables to Push', rank: 'Signal Listener', steps: [
    ['stream', 'Open a postoffice.customer push stream'],
    ['arrived', 'Receive a pushed arrived event'],
  ] },
  { id: 'm3', title: 'Scripted Tool Loop', rank: 'Counter Clerk', steps: [
    ['stream', 'Open a sorting.timer push stream'],
    ['process', 'Process an item for a waiting customer'],
    ['ready', 'Receive the matching ready event'],
    ['dispatch', 'Dispatch the item and earn Star Coins'],
  ] },
  { id: 'm4', title: 'Cursor Time Travel', rank: 'Cursor Navigator', steps: [
    ['missed', 'Create a street event to replay'],
    ['replay', 'Poll with a prior cursor and replay that event'],
  ] },
  { id: 'm5', title: 'Station Jam Drill', rank: 'Chaos Dispatcher', steps: [
    ['drill', 'Jam a station and get a customer grumbling'],
    ['say', 'Soothe a customer with say'],
    ['clear', 'Clear a jammed station'],
  ] },
  { id: 'm6', title: 'Signed Webhooks Boss', rank: 'Galactic Postmaster', bonus: true, steps: [
    ['subscribe', 'Verify a webhook subscription'],
    ['deliver', 'Deliver a signed occurrence to the callback'],
  ] },
] as const;

export type MissionId = (typeof missions)[number]['id'];
export type QuestAction =
  | { action: 'mode'; mode: QuestMode }
  | { action: 'select'; mission: MissionId }
  | { action: 'drill'; drill: QuestDrill }
  | { action: 'skip-bonus' | 'reset' }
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
    bonus?: boolean;
  }[];
  guardFeedback: GuardFeedback | null;
  totals: { coins: number; pushed: number; polled: number; webhooked: number };
}

type ToolOutcome =
  | { value: unknown; before?: StationStatus; timerPosition: number }
  | { error: string };

export class QuestTracker {
  mode: QuestMode = 'quest';
  private selected: MissionId = 'm1';
  private activeIndex = 0;
  private skipped = false;
  private readonly progress = new Map<MissionId, Set<string>>();
  private readonly evidence = new Map<MissionId, { cursor: number; method: string }>();
  private feedback: GuardFeedback | null = null;
  private feedbackId = 0;
  private processed?: { station: Station; after: number; ready: boolean };
  private checkpoint?: { cursor: string; eventId: string };
  private grumbled = false;
  private jammed = false;
  private readonly webhookIds = new Set<string>();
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
        ...('bonus' in mission && { bonus: true }),
      })),
      guardFeedback: this.feedback, totals: { ...this.totals },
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
        this.hint(wire, 'The item is still sorting', 'Wait for sorting.timer with state "ready" in Response → Timeline. Open the event row and select JSON to confirm the item before dispatching.');
      }
      if (name === 'process' && /^(Unknown mail item|No free )/.test(outcome.error)) {
        this.hint(wire, 'Check the sorting station', 'Run look to refresh {{office_item}}. If the matching station is jammed, run clear before trying process again.');
      }
      if (name === 'clear' && /is already clear\.$/.test(outcome.error) && this.at('m5')) {
        this.hint(wire, 'That station is idle', 'Click Start Jam Drill and run look again to capture {{office_jammed_station}} before calling clear.');
      }
      return;
    }
    const value = outcome.value as Record<string, unknown>;
    if (name === 'look') this.mark('m1', 'look', wire);
    if (name === 'process' && this.at('m3') && typeof value.customerId === 'string') {
      this.processed = { station: value as unknown as Station, after: outcome.timerPosition, ready: false };
      this.mark('m3', 'process', wire);
    }
    if (name === 'dispatch') {
      if (this.mode === 'quest' && !this.graduated && typeof value.tip === 'number') this.totals.coins += value.tip;
      if (this.processed?.ready && value.station === this.processed.station.id && value.item === this.processed.station.item) {
        this.mark('m3', 'dispatch', wire);
      }
    }
    if (name === 'say' && this.at('m5')) {
      if (!args.customer_id) {
        this.hint(wire, 'Address the waiting customer', 'Run look and pass customer_id: "{{office_customer_id}}" to say so the customer gets soothed.');
      }
      if (this.has('m5', 'drill') && value.soothed === true) this.mark('m5', 'say', wire);
    }
    if (name === 'clear' && this.has('m5', 'drill') && outcome.before === 'jammed') {
      this.mark('m5', 'clear', wire);
    }
  }

  onStreamOpened(name: OfficeEventName, wire: WireEntry) {
    if (name === 'postoffice.customer') this.mark('m2', 'stream', wire);
    if (name === 'sorting.timer') this.mark('m3', 'stream', wire);
  }

  onEventPushed(event: Occurrence, position: number, wire: WireEntry) {
    if (this.mode === 'quest' && !this.graduated) this.totals.pushed++;
    this.onStreamOpened(event.name, wire);
    if (event.name === 'postoffice.customer' && event.data.kind === 'arrived') this.mark('m2', 'arrived', wire);
    const order = this.processed;
    if (this.at('m3') && event.name === 'sorting.timer' && order && position > order.after) {
      const { state, item, station } = event.data;
      if (state === 'ready' && order.station.id === station && order.station.item === item) {
        order.ready = true;
        this.mark('m3', 'ready', wire);
      }
    }
  }

  wantsCheckpoint() { return this.at('m4') && !this.has('m4', 'missed'); }
  captureCheckpoint(cursor: string, eventId: string, wire: WireEntry) {
    if (!this.at('m4')) return;
    this.checkpoint = { cursor, eventId };
    this.mark('m4', 'missed', wire);
  }

  onPollResult(name: OfficeEventName, requested: string | null | undefined, page: { events: Occurrence[]; truncated: boolean }, wire: WireEntry) {
    if (this.mode === 'quest' && !this.graduated) this.totals.polled += page.events.length;
    if (name !== 'street.happening' || !this.at('m4')) return;
    const checkpoint = this.checkpoint;
    if (checkpoint && requested && !page.truncated && page.events.some(event => event.eventId === checkpoint.eventId)) {
      this.mark('m4', 'replay', wire);
    } else {
      this.hint(wire, 'Start from the checkpoint', 'Click Trigger Space Goose if you need a checkpoint, then paste Copy Cursor literally into Subscription options → cursor. Postman resolves variables in Arguments, while cursor takes the exact value.');
    }
  }

  onOfficeEvent(event: OfficeEvent, evidence: () => WireEntry) {
    if (!this.at('m5')) return;
    if (event.name === 'postoffice.customer' && event.data.kind === 'grumbling') this.grumbled = true;
    if (event.name === 'sorting.timer' && event.data.kind === 'jammed') this.jammed = true;
    if (this.grumbled && this.jammed && !this.has('m5', 'drill')) this.mark('m5', 'drill', evidence());
  }

  onWebhookSubscribed(id: string, wire: WireEntry) {
    if (!this.at('m6')) return;
    this.webhookIds.add(id);
    this.mark('m6', 'subscribe', wire);
  }

  onWebhookDelivered(id: string, wire: WireEntry) {
    if (this.mode === 'quest' && !this.graduated) this.totals.webhooked++;
    if (this.webhookIds.has(id)) this.mark('m6', 'deliver', wire);
  }

  onEventError(wire: WireEntry) {
    this.hint(wire, 'Check the room filter', 'Save the MCP Request in a Collection. In Scripts → After response, save the event_filter returned by open_post_office with pm.collectionVariables. Use {{office_filter_room}} and {{office_subscription_key}} in Arguments. Run-local pm.variables values are unavailable to the Events form.');
  }
}
