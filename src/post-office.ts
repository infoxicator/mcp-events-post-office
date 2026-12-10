import type { EventTrigger, Happening, OfficeSnapshot, WireEntry } from '../server/office';
import { icon, postmanMark, type Icon } from './art';
import { paintScene, sceneMarkup, sceneEffects } from './scene';
import { mountQuest, questModeMarkup, questPanelMarkup, sandboxPanelMarkup } from './quest';
import { afterResponseScript } from './quest-script';
import './style.css';
import './counter-details.css';

export interface PostOfficeOptions {
  room: string;
  origin: string;
  embedded?: boolean;
  openLink?: (url: string) => Promise<void>;
  toggleDisplayMode?: () => Promise<void>;
}

export interface PostOfficeView {
  dispose(): void;
  setDisplayMode(available: boolean, fullscreen: boolean): void;
}

const roomPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isRoomSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && roomPattern.test(value);

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]!));
const timeOf = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const feedTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
const timeLabel = (time: number) => Number.isFinite(time) ? timeOf.format(time) : '—';
const weather: { type: Happening; label: string; icon: Icon }[] = [
  { type: 'goose', label: 'Space Goose', icon: 'goose' },
  { type: 'rush', label: 'Mail Shuttle', icon: 'rocket' },
  { type: 'rain', label: 'Meteor Rain', icon: 'meteor' },
  { type: 'flicker', label: 'Power Flicker', icon: 'flicker' },
];
const metrics = [
  { id: 'dispatched', label: 'Dispatched' },
  { id: 'coins', label: 'Coins' },
  { id: 'leftWaiting', label: 'Left' },
  { id: 'deadLettered', label: 'Airlock' },
] as const;
const eventChannels = ['customer.status', 'station.status', 'office.incident'] as const;
const eventGuide = {
  'customer.status': {
    meaning: 'A customer arrives, grumbles as patience drops, or leaves.',
    kinds: 'arrived · grumbling · left',
    example: { kind: 'arrived', customer_id: 'c1', name: 'Mint', item: 'postcard', patience_s: 150 },
    triggers: [
      ['arrived', 'Arrived', 'Seat a customer at a free dock'],
      ['grumbling', 'Grumbling', 'Make a waiting customer grumble'],
      ['left', 'Left', 'Make a waiting customer leave'],
    ],
  },
  'station.status': {
    meaning: 'A station finishes sorting after 8–30 seconds or jams if ready mail sits too long.',
    kinds: 'ready · jammed',
    example: { station: 'press-1', item: 'airmail', state: 'ready' },
    triggers: [
      ['ready', 'Ready', 'Finish processing now, or sort a demo item'],
      ['jammed', 'Jammed', 'Jam an active station, or jam a demo press'],
    ],
  },
  'office.incident': {
    meaning: 'Space Goose, Mail Shuttle, Meteor Rain, Power Flicker, Space Moths, or a shift change.',
    kinds: 'goose · rush · rain · flicker · moths · closing · fresh_shift',
    example: { kind: 'goose', text: 'HONK! A space goose waddled across the counter.' },
    triggers: [
      ...weather.map(({ type, label }) => [type, label, `Trigger ${label}`]),
      ['moths', 'Space Moths', 'Release space moths from the airlock'],
    ],
  },
};
const activityLabels: Record<string, string> = {
  'customer.status': 'Customer', 'station.status': 'Sorting timer', 'left waiting': 'Customer left',
  'process()': 'Sorting started', 'dispatch()': 'Dispatched', 'clear()': 'Sent to airlock',
  'say()': 'Clerk spoke', 'events/stream': 'Stream changed', 'look()': 'Clerk on duty',
};
type Action = 'stand-in' | 'bell' | 'happening' | 'reset' | 'trigger' | 'quest';

const mcpUrlBox = (url: string) => `<div class="connection-box">
  <code tabindex="0" title="${escapeHtml(url)}">${escapeHtml(url)}</code>
  <button class="icon-button" type="button" data-copy="postman" aria-label="Copy MCP URL" title="Copy MCP URL">${icon('copy', 15)}</button>
</div>`;

const scriptActions = `<div class="connect-quest-actions">
  <button class="button" type="button" data-copy="script">${icon('copy', 13)}Copy After response script</button>
  <details class="connect-script"><summary>View script</summary><pre tabindex="0">${escapeHtml(afterResponseScript)}</pre></details>
</div>`;

/** Inside an MCP host (Postman's Response → Preview) the player is already connected. */
function embeddedConnectMarkup(connections: { postman: string }) {
  return `<p>Started from the Space Post Office collection? You’re connected and ready to play.</p>
  <details class="connect-setup">
  <summary>Set up the request yourself</summary>
  <ol aria-label="Set up the game in Postman">
    <li><b>Create the request.</b> In Postman, click <b>New → MCP</b>, choose <b>HTTP</b>, and paste this URL. Save the request to a collection.${mcpUrlBox(connections.postman)}</li>
    <li><b>Add the script.</b> Paste the starter script into <b>Scripts → After response</b>. It saves the room details as collection variables that the missions use.${scriptActions}</li>
    <li><b>Start the game.</b> Click <b>Connect</b>. In <b>Message → Tools</b>, open the <b>Start a post office shift</b> tool, leave <code>room</code> empty, and click <b>Run</b>. To come back to the same room later, run it with <code>room</code> = <code>{{office_room}}</code>; leaving it empty starts a new room. The counter opens in <b>Response → Preview</b>, ready for Mission 1.</li>
  </ol>
  </details>`;
}

/** On the hosted web page the visitor hasn't connected anything yet, so lead with the endpoint and join this room. */
function hostedConnectMarkup(room: string, connections: { postman: string }) {
  const roomCode = `<code>${escapeHtml(room)}</code><button class="icon-button connect-room-copy" type="button" data-copy="code" aria-label="Copy room code" title="Copy room code">${icon('copy', 13)}</button>`;
  return `<p>Play the quest from Postman or any MCP client. This server’s MCP endpoint:</p>
  ${mcpUrlBox(connections.postman)}
  <p class="connect-heading"><b>Play in Postman, step by step</b></p>
  <ol aria-label="Set up the game in Postman">
    <li><b>Create a new MCP request.</b> In Postman, click <b>New → MCP</b>, choose <b>HTTP</b>, and paste the URL above.</li>
    <li><b>Add the script.</b> Open <b>Scripts → After response</b> and paste the starter script. It saves the room details as collection variables that the missions use.${scriptActions}</li>
    <li><b>Save it to a collection.</b> Click <b>Save</b> and pick a collection, or create one such as <i>Space Post Office</i>. The script stores its variables there, so the request must live in a collection.</li>
    <li><b>Run it.</b> Click <b>Connect</b>. In <b>Message → Tools</b>, open <b>Start a post office shift</b>, set <code>room</code> = ${roomCode}, and click <b>Run</b>. The counter opens in <b>Response → Preview</b>, and the missions on this page tick off as your MCP traffic arrives. Leave <code>room</code> empty to start a fresh room instead.</li>
  </ol>
  <p class="connect-other">Using ChatGPT, Claude, or another MCP client? Add the URL above as a remote HTTP server, then call <b>Start a post office shift</b> (<code>open_post_office</code>) with the same room code.</p>`;
}

function markup(options: PostOfficeOptions, roomUrl: string, connections: { postman: string }) {
  const home = escapeHtml(new URL('/', options.origin).href);
  return `<header class="masthead">
    <div class="brand">
      <span class="brand-mark">${postmanMark}</span><span class="wordmark">Postman</span>
      <span class="brand-divider" aria-hidden="true"></span><h1>Space Post Office</h1>
    </div>
    <div class="masthead-actions">
      ${questModeMarkup}
      <div class="room-pill">
        <span class="room-label">Room code:</span>
        <code>${escapeHtml(options.room)}</code>
        <button class="icon-button" type="button" data-copy="room" aria-label="Copy room link" title="Copy room link">${icon('copy', 15)}</button>
        <a class="icon-button" data-open-link href="${home}" aria-label="New room" title="New room">${icon('plus', 16)}</a>
      </div>
      <div class="room-status" data-status="standby" role="status"><span class="status-dot"></span><span data-room-status>STANDBY</span></div>
      ${options.embedded ? `<a class="button embedded-open" data-open-link href="${escapeHtml(roomUrl)}" target="_blank" rel="noopener noreferrer">Open${icon('arrow', 14)}</a>
      <button class="button icon-button" data-display type="button" aria-label="Expand app" title="Expand app" hidden>${icon('expand', 17)}</button>` : ''}
    </div>
  </header>

  <main class="dashboard">
    ${questPanelMarkup}
    <section class="counter-panel" aria-label="Live service counter">${sceneMarkup()}</section>

    <aside class="ledger" aria-label="Office controls and activity">
      ${sandboxPanelMarkup}
      <section class="side-panel controls-panel" aria-labelledby="controls-title">
        <header class="panel-top"><h2 id="controls-title">Controls</h2>
          <div class="stand-in-line" hidden><span data-counter-hint></span><button class="icon-button" type="button" data-action="stand-in" aria-label="Dismiss stand-in" title="Dismiss stand-in">${icon('stop', 13)}</button></div>
        </header>
        <button type="button" class="button button-primary" data-counter-primary disabled>Launch Stand-in</button>
        <div class="action-buttons">
          ${weather.map(entry => `<button type="button" class="button" data-action="happening" data-happening="${entry.type}" data-event-accent="office.incident" title="${entry.label} · fires office.incident"${entry.type === 'rain' ? ' aria-pressed="false"' : ''}>${icon(entry.icon)}<span>${entry.label}</span></button>`).join('')}
        </div>
      </section>

      <section class="side-panel score-panel" aria-labelledby="score-title">
        <header class="panel-top"><h2 id="score-title">Score</h2>
          <div class="reset-buttons">
            <button class="quiet-button" type="button" data-cancel-reset aria-label="Cancel reset" title="Cancel reset" hidden>${icon('close', 13)}</button>
            <button class="quiet-button" type="button" data-action="reset" aria-label="Reset score" title="Reset score">${icon('reset', 15)}<span hidden>Confirm?</span></button>
          </div>
        </header>
        <div class="score-grid">
          ${metrics.map(metric => `<div class="metric" data-metric="${metric.id}"><strong data-score="${metric.id}">0</strong><span>${metric.label}</span></div>`).join('')}
        </div>
      </section>

      <section class="side-panel feed-panel" aria-labelledby="feed-title">
        <header class="panel-top"><h2 id="feed-title">Activity</h2></header>
        <ol class="activity-feed" data-feed aria-live="polite" aria-relevant="additions"></ol>
      </section>

      <section class="side-panel connect-panel" aria-labelledby="connect-title">
        <header class="panel-top"><h2 id="connect-title">Connect</h2></header>
        <div class="connect-quest">${options.embedded ? embeddedConnectMarkup(connections) : hostedConnectMarkup(options.room, connections)}</div>
      </section>
    </aside>

    <section class="wire-panel" aria-labelledby="channels-title">
      <div class="wire-bar">
        <h2 id="channels-title">On the wire</h2>
        <div class="wire-channels">
          ${eventChannels.map(name => `<details class="event-channel" name="wire-event-inspector" data-event-card="${name}">
            <summary title="Inspect and trigger ${name}"><code>${name}</code><span class="channel-dot" aria-hidden="true"></span>${icon('chevron', 12)}</summary>
            <div class="channel-stats">
              <p>${eventGuide[name].meaning}</p>
              <code class="channel-kinds">${eventGuide[name].kinds}</code>
              <pre aria-label="Example payload">${escapeHtml(JSON.stringify(eventGuide[name].example, null, 2))}</pre>
              <div class="channel-numbers"><span><b data-stat="streams">0</b> streams</span><span><b data-stat="webhooks">0</b> webhooks</span><span><b data-stat="pushed">0</b> pushed</span><span><b data-stat="polled">0</b> polled</span></div>
              <span class="channel-cursor">Cursor <code data-stat="cursor">—</code></span>
              <div class="channel-triggers" role="group" aria-label="Trigger ${name}">
                ${eventGuide[name].triggers.map(([kind, label, hint]) => `<button class="button" type="button" data-trigger="${kind}" title="${hint}" disabled>${label}</button>`).join('')}
              </div>
            </div>
          </details>`).join('')}
        </div>
        <div class="wire-actions">
          <button class="icon-button" type="button" data-copy="endpoint" aria-label="Copy MCP endpoint" title="Copy MCP endpoint">${icon('copy', 16)}</button>
          <button class="quiet-button wire-toggle" type="button" data-wire-toggle aria-expanded="false" aria-controls="wire-drawer">Wire log${icon('chevron', 17)}</button>
        </div>
      </div>
      <div id="wire-drawer" hidden>
        <div class="wire-tools"><span><b data-wire-count>0</b> entries</span><label><input type="checkbox" data-show-heartbeats> Heartbeats</label></div>
        <p class="empty-message" data-wire-error role="status" hidden></p>
        <div class="wire-content" data-wire></div>
      </div>
    </section>
  </main>
  <div class="toast" data-toast role="status" hidden></div>`;
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const field = document.createElement('textarea');
    field.value = value;
    field.className = 'clipboard-field';
    const previousFocus = document.activeElement;
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
    if (!copied) throw new Error('Clipboard access is unavailable in this view.');
  }
}

function readSnapshot(value: unknown) {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as { state?: unknown; snapshot?: unknown; room?: unknown; stations?: unknown; customers?: unknown };
  if (record.state || record.snapshot) return readSnapshot(record.state ?? record.snapshot);
  if (!isRoomSlug(record.room) || !Array.isArray(record.stations) || !Array.isArray(record.customers)) return undefined;
  return value as OfficeSnapshot;
}

export function mountPostOffice(root: HTMLElement, options: PostOfficeOptions): PostOfficeView {
  const roomPath = `/r/${encodeURIComponent(options.room)}`;
  const roomUrl = new URL(roomPath, options.origin).href;
  const endpoint = `${roomUrl}/mcp`;
  const connections = { postman: new URL('/mcp', options.origin).href };
  root.classList.toggle('embedded', Boolean(options.embedded));
  root.innerHTML = markup(options, roomUrl, connections);

  const get = <T extends HTMLElement = HTMLElement>(query: string) => root.querySelector<T>(query)!;
  const set = (query: string, value: string) => {
    const element = get(query);
    if (element.textContent !== value) element.textContent = value;
  };
  const scene = root.querySelector<SVGSVGElement>('.office-scene')!;
  const effects = sceneEffects(scene);
  const bell = scene.querySelector<SVGGElement>('.scene-bell')!;
  const drawer = get('#wire-drawer');
  const wireToggle = get<HTMLButtonElement>('[data-wire-toggle]');
  const feed = get<HTMLOListElement>('[data-feed]');
  const actionButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-action]'));
  const triggerButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-trigger]'));
  const stations = Array.from(scene.querySelectorAll<SVGGElement>('.station'));
  const primary = get<HTMLButtonElement>('[data-counter-primary]');
  const reset = get<HTMLButtonElement>('[data-action="reset"]');
  const cancelReset = get<HTMLButtonElement>('[data-cancel-reset]');
  const heartbeat = get<HTMLInputElement>('[data-show-heartbeats]');
  const displayButton = root.querySelector<HTMLButtonElement>('[data-display]');
  const toast = get('[data-toast]');
  const lifetime = new AbortController();
  const clientCopies = { room: roomUrl, code: options.room, endpoint, script: afterResponseScript, ...connections };
  const feedItems = new Map<number, HTMLLIElement>();
  let snapshot: OfficeSnapshot | undefined;
  let eventCursor = 0;
  let pushCursor = 0;
  let wireKey: string | undefined;
  let wireEntries: WireEntry[] = [];
  let wireLogCursor = 0;
  let wireBoot: string | undefined;
  let resetArmed = false;
  let primaryKey = '';
  let previousStateKey = '';
  let toastTimer = 0;
  let resetTimer = 0;
  let refreshTimer = 0;
  let busy = false;
  let latestRequest = 0;
  let pollRequest: AbortController | undefined;

  actionButtons.forEach(button => { button.disabled = true; });
  bell.setAttribute('aria-disabled', 'true');
  primary.disabled = true;

  const notify = (message: string, error = false) => {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.dataset.error = String(error);
    toast.hidden = false;
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3300);
  };

  function copy(value: string) {
    void copyText(value).then(() => notify('Copied.'), error => notify(error.message, true));
  }

  const quest = mountQuest(root, {
    signal: lifetime.signal,
    action: body => act('quest', body), copy, inspect: cursor => { void inspectWire(cursor); },
  });

  function paintFeed(state: OfficeSnapshot) {
    const activity = [...state.activity].sort((a, b) => b.id - a.id).slice(0, 20);
    const activeIds = new Set(activity.map(item => item.id));
    for (const [id, node] of feedItems) {
      if (!activeIds.has(id)) { node.remove(); feedItems.delete(id); }
    }
    for (const [index, item] of activity.entries()) {
      if (feedItems.has(item.id)) continue;
      const label = item.label ?? activityLabels[item.chip ?? ''] ?? item.chip ?? item.text;
      const li = document.createElement('li');
      li.className = `feed-row feed-${item.category}`;
      const time = Number.isFinite(item.time) ? feedTime.format(item.time) : '—';
      li.innerHTML = `<time>${time}</time><span class="feed-chip" title="${escapeHtml(item.text)}"><i></i><span>${escapeHtml(label)}</span></span>`;
      feed.insertBefore(li, feed.children[index] ?? null);
      feedItems.set(item.id, li);
    }
  }

  function paintWire(entries: WireEntry[]) {
    wireEntries = entries;
    const rows = entries.filter(row => heartbeat.checked || !row.quiet);
    const key = rows.map(row => `${row.cursor}:${row.time}`).join(',');
    if (key === wireKey) return;
    wireKey = key;
    set('[data-wire-count]', String(rows.length));
    const target = get('[data-wire]');
    if (!rows.length) {
      target.innerHTML = '<p class="empty-message">No traffic yet</p>';
      return;
    }
    target.querySelector('.empty-message')?.remove();
    const displayed = new Map(Array.from(target.querySelectorAll<HTMLDetailsElement>('.wire-row'), row => [row.dataset.wireId, row]));
    let next = target.firstElementChild;
    for (const row of rows) {
      const rowId = `${row.cursor}:${row.time}`;
      let node = displayed.get(rowId);
      if (node) displayed.delete(rowId);
      else {
        node = document.createElement('details');
        node.className = 'wire-row';
        node.dataset.wireId = rowId;
        node.dataset.wireCursor = String(row.cursor);
        if ((row.payload as { isError?: boolean } | undefined)?.isError === true) node.dataset.error = 'true';
        node.innerHTML = `<summary><span class="wire-direction">${escapeHtml(row.direction)}</span><code>${escapeHtml(row.method)}</code><span class="wire-summary">${escapeHtml(row.summary)}</span><time>${timeLabel(row.time)}</time></summary>
          <pre>${escapeHtml(JSON.stringify(row.payload ?? row, null, 2))}</pre>`;
      }
      if (node === next) next = next.nextElementSibling;
      else target.insertBefore(node, next);
    }
    for (const node of displayed.values()) node.remove();
  }

  function syncControls() {
    const expired = Boolean(snapshot && snapshot.remainingMs <= 0);
    const available = Boolean(snapshot) && !expired && !busy;
    quest.paint(snapshot?.quest, !available);
    actionButtons.forEach(button => { button.disabled = !available; });
    triggerButtons.forEach(button => { button.disabled = !available; });
    stations.forEach(station => {
      const active = available && ['processing', 'ready'].includes(station.dataset.status ?? '');
      station.setAttribute('aria-disabled', String(!active));
      station.setAttribute('tabindex', active ? '0' : '-1');
    });
    reset.disabled = !snapshot || busy;
    cancelReset.hidden = !resetArmed;
    const resetLabel = resetArmed ? 'Confirm reset' : 'Reset score';
    reset.setAttribute('aria-label', resetLabel);
    reset.title = resetLabel;
    reset.querySelector('span')!.hidden = !resetArmed;
    bell.setAttribute('aria-disabled', String(!available));
    bell.setAttribute('aria-label', snapshot?.open ? 'Ring Bell' : 'Knock knock');
    get('[data-happening="rain"]').setAttribute('aria-pressed', String(Boolean(snapshot?.rain)));

    const primaryAction = expired ? 'reset' : snapshot?.open ? 'bell' : 'stand-in';
    const label = expired ? (resetArmed ? 'Confirm?' : 'Reset Shift')
      : snapshot?.open ? 'Ring Bell' : snapshot?.standIn ? 'Launching…' : 'Launch Stand-in';
    if (label !== primaryKey) {
      primary.textContent = label;
      primaryKey = label;
    }
    primary.dataset.primaryAction = primaryAction;
    primary.title = primaryAction === 'bell' ? 'Seats a customer at a free dock · fires customer.status' : '';
    if (primaryAction === 'bell') primary.dataset.eventAccent = 'customer.status';
    else delete primary.dataset.eventAccent;
    primary.disabled = !snapshot || busy || (!expired && !snapshot.open && snapshot.standIn);
    const standInSeconds = Math.ceil((snapshot?.standInRemainingMs ?? 0) / 1000);
    get('.stand-in-line').hidden = !standInSeconds || expired;
    if (standInSeconds) {
      const clock = `${Math.floor(standInSeconds / 60)}:${String(standInSeconds % 60).padStart(2, '0')}`;
      set('[data-counter-hint]', `Stand-in · ${clock} left`);
    }
  }

  function cancelResetPrompt() {
    clearTimeout(resetTimer);
    resetArmed = false;
    syncControls();
  }

  function requestReset() {
    if (!snapshot || busy) return;
    if (resetArmed) void act('reset');
    else {
      resetArmed = true;
      resetTimer = window.setTimeout(cancelResetPrompt, 6500);
      syncControls();
    }
  }

  function paint(state: OfficeSnapshot) {
    if (snapshot && state.boot && snapshot.boot !== state.boot) {
      eventCursor = 0;
      pushCursor = 0;
      previousStateKey = '';
      feedItems.clear();
      feed.replaceChildren();
      effects.reset();
      snapshot = undefined;
    }
    if (state.boot && wireBoot !== state.boot) resetWire(state.boot);
    const recent = snapshot ? state.events.filter(event => event.cursor > eventCursor) : [];
    const deliveries = state.wireLog.filter(entry =>
      entry.cursor > pushCursor && (entry.method === 'notifications/events/event'
        || (entry.method === 'webhook' && (entry.payload as { phase?: string })?.phase === 'delivered')));
    const pushedIds = new Set(deliveries.map(entry => (entry.payload as { eventId?: unknown } | undefined)?.eventId));
    const pushed = snapshot ? state.events.filter(event => pushedIds.has(event.id)) : [];
    pushCursor = Math.max(pushCursor, ...deliveries.map(entry => entry.cursor));
    eventCursor = state.cursor;
    snapshot = state;

    const roomStatus = state.remainingMs <= 0 ? 'closed' : state.open ? 'open' : 'standby';
    get('.room-status').dataset.status = roomStatus;
    get('.room-status').removeAttribute('title');
    const webhookCount = (state.subscriptions ?? []).reduce((total, entry) => total + entry.webhooks, 0);
    const transports = [
      state.streams ? `${state.streams} ${state.streams === 1 ? 'stream' : 'streams'}` : '',
      webhookCount ? `${webhookCount} ${webhookCount === 1 ? 'webhook' : 'webhooks'}` : '',
    ].filter(Boolean);
    set('[data-room-status]', roomStatus === 'open' ? ['OPEN', transports.join(', ')].filter(Boolean).join(' · ')
      : roomStatus === 'closed' ? 'CLOSED' : 'STANDBY');
    for (const channel of eventChannels) {
      const delivery = state.subscriptions?.find(entry => entry.name === channel);
      const card = get(`[data-event-card="${channel}"]`);
      card.dataset.live = String(Boolean(delivery?.streams || delivery?.webhooks));
      for (const stat of ['streams', 'pushed', 'polled', 'webhooks'] as const) {
        set(`[data-event-card="${channel}"] [data-stat="${stat}"]`, String(delivery?.[stat] ?? 0));
      }
      set(`[data-event-card="${channel}"] [data-stat="cursor"]`, delivery?.cursor ?? '—');
      if (delivery?.pushed && Number(card.dataset.pushed ?? 0) < delivery.pushed && previousStateKey) {
        card.querySelector('.channel-dot')!.animate([
          { transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.9)', opacity: .8 }, { transform: 'scale(1)', opacity: 1 },
        ], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650 });
      }
      card.dataset.pushed = String(delivery?.pushed ?? 0);
    }
    for (const metric of metrics) set(`[data-score="${metric.id}"]`, String(state.score[metric.id]));
    paintScene(scene, state, recent, pushed, effects);
    const stateKey = `${state.activity[0]?.id ?? 0}/${state.activity.length}`;
    if (stateKey !== previousStateKey) {
      paintFeed(state);
      previousStateKey = stateKey;
    }
    paintWire(mergeWire(state.wireLog));
    syncControls();
  }

  async function request(path: string, init?: RequestInit) {
    const signals = [lifetime.signal, AbortSignal.timeout(8000)];
    if (init?.signal) signals.push(init.signal);
    const signal = AbortSignal.any(signals);
    const response = await fetch(`${roomUrl}/${path}`, { ...init, signal, cache: 'no-store' });
    const data: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const message = typeof data === 'object' && data !== null && 'error' in data ? data.error : undefined;
      throw new Error(typeof message === 'string' ? message : `The office returned HTTP ${response.status}.`);
    }
    return data;
  }

  function mergeWire(entries: WireEntry[]) {
    const combined = new Map(wireEntries.map(row => [row.cursor, row]));
    for (const row of entries) combined.set(row.cursor, row);
    return [...combined.values()].sort((a, b) => b.cursor - a.cursor).slice(0, 300);
  }

  function resetWire(boot: string) {
    wireBoot = boot;
    wireLogCursor = 0;
    wireKey = undefined;
    get('[data-wire]').replaceChildren();
    paintWire([]);
  }

  async function inspectWire(cursor: number) {
    if (drawer.hidden) wireToggle.click();
    try {
      const selector = `[data-wire-cursor="${cursor}"]`;
      if (wireEntries.some(row => row.cursor === cursor && row.quiet)) {
        heartbeat.checked = true;
        paintWire(wireEntries);
      }
      if (!drawer.querySelector(selector)) await refreshWire();
      if (wireEntries.some(row => row.cursor === cursor && row.quiet) && !heartbeat.checked) {
        heartbeat.checked = true;
        paintWire(wireEntries);
      }
      const row = drawer.querySelector<HTMLDetailsElement>(selector);
      if (!row) {
        notify('That frame has aged out of the Wire log.', true);
        return;
      }
      drawer.querySelector('.wire-highlight')?.classList.remove('wire-highlight');
      row.classList.add('wire-highlight');
      row.open = true;
      row.querySelector('summary')?.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (!lifetime.signal.aborted) notify(error instanceof Error ? error.message : 'Could not open the Wire log.', true);
    }
  }

  async function refreshWire(signal?: AbortSignal) {
    if (drawer.hidden) return;
    const query = new URLSearchParams({ cursor: String(wireLogCursor), boot: wireBoot ?? '' });
    const data = await request(`log?${query}`, { signal }) as { boot: string; cursor: number; entries: WireEntry[] };
    if (signal?.aborted || drawer.hidden) return;
    if (typeof data?.boot !== 'string' || typeof data.cursor !== 'number' || !Array.isArray(data.entries)) {
      throw new Error('The office returned an unexpected wire log.');
    }
    if (wireBoot !== data.boot) resetWire(data.boot);
    wireLogCursor = data.cursor;
    paintWire(mergeWire(data.entries));
    get('[data-wire-error]').hidden = true;
  }

  function queueRefresh(delay = 1000) {
    clearTimeout(refreshTimer);
    if (!lifetime.signal.aborted) refreshTimer = window.setTimeout(() => { void refresh(); }, delay);
  }

  async function refresh() {
    if (busy || lifetime.signal.aborted) return;
    const index = ++latestRequest;
    const controller = new AbortController();
    pollRequest = controller;
    try {
      const state = readSnapshot(await request('state', { signal: controller.signal }));
      if (!state || state.room !== options.room) throw new Error('The office returned an unexpected room state.');
      if (index !== latestRequest) return;
      paint(state);
      await refreshWire(controller.signal).catch(error => {
        if (controller.signal.aborted || lifetime.signal.aborted || drawer.hidden) return;
        const status = get('[data-wire-error]');
        status.textContent = error.message;
        status.hidden = false;
      });
    } catch (error) {
      if (!controller.signal.aborted && !lifetime.signal.aborted && index === latestRequest) {
        const message = error instanceof Error ? error.message : 'The office could not be reached.';
        set('[data-room-status]', snapshot ? 'Reconnecting…' : message);
        const status = get('.room-status');
        status.title = message;
        status.dataset.status = 'standby';
      }
    } finally {
      if (index === latestRequest) queueRefresh();
    }
  }

  async function act(action: Action, body: object = {}) {
    if (busy || !snapshot || (snapshot.remainingMs <= 0 && action !== 'reset')) return;
    busy = true;
    if (action === 'reset') cancelResetPrompt();
    ++latestRequest;
    pollRequest?.abort();
    syncControls();
    try {
      const value = await request(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'stand-in' ? { enabled: !snapshot.standIn } : body),
      });
      if (action === 'reset') notify('Shift reset.');
      const state = readSnapshot(value);
      if (state?.room === options.room) paint(state);
    } catch (error) {
      if (!lifetime.signal.aborted) notify(error instanceof Error ? error.message : 'The counter action failed.', true);
    } finally {
      busy = false;
      syncControls();
      queueRefresh(0);
    }
  }

  function triggerEvent(trigger: EventTrigger) {
    void act('trigger', trigger);
  }

  function advanceStation(station: Element) {
    if (station.getAttribute('aria-disabled') === 'true') return;
    triggerEvent({ event: 'station.status', kind: station.getAttribute('data-status') === 'ready' ? 'jammed' : 'ready', station: station.id });
  }

  root.addEventListener('click', event => {
    const target = (event.target as Element).closest<HTMLElement>('[data-trigger], .station, [data-action], [data-copy], [data-display], [data-open-link], [data-counter-primary], [data-cancel-reset], .scene-bell');
    if (!target) return;
    if (target.hasAttribute('data-cancel-reset')) {
      cancelResetPrompt();
      reset.focus();
    } else if (target.dataset.trigger) {
      triggerEvent({ event: target.closest<HTMLElement>('[data-event-card]')!.dataset.eventCard, kind: target.dataset.trigger } as EventTrigger);
    } else if (target.classList.contains('station')) advanceStation(target);
    else if (target.dataset.action === 'reset' || target.dataset.primaryAction === 'reset') requestReset();
    else if (target.dataset.primaryAction) void act(target.dataset.primaryAction as Action);
    else if (target.dataset.action) void act(target.dataset.action as Action, { type: target.dataset.happening });
    else if (target.classList.contains('scene-bell')) void act('bell');
    else if (target.dataset.copy) {
      const kind = target.dataset.copy as keyof typeof clientCopies;
      copy(clientCopies[kind]);
    } else if (target.hasAttribute('data-open-link') && options.openLink) {
      event.preventDefault();
      void options.openLink((target as HTMLAnchorElement).href).catch(error => notify(error.message, true));
    } else if (target.hasAttribute('data-display')) {
      void options.toggleDisplayMode?.().catch(error => notify(error.message, true));
    }
  }, { signal: lifetime.signal });
  root.addEventListener('keydown', event => {
    const target = event.target as Element;
    if (target === bell && [' ', 'Enter'].includes(event.key)) {
      event.preventDefault();
      void act('bell');
      return;
    }
    if (target.classList.contains('station') && [' ', 'Enter'].includes(event.key)) {
      event.preventDefault();
      advanceStation(target);
      return;
    }
  }, { signal: lifetime.signal });
  heartbeat.addEventListener('change', () => paintWire(wireEntries), { signal: lifetime.signal });
  wireToggle.addEventListener('click', () => {
    drawer.hidden = !drawer.hidden;
    wireToggle.setAttribute('aria-expanded', String(!drawer.hidden));
    if (!drawer.hidden) queueRefresh(0);
  }, { signal: lifetime.signal });

  paintScene(scene, undefined);
  void refresh();

  return {
    setDisplayMode(available, fullscreen) {
      if (!displayButton) return;
      displayButton.hidden = !available;
      const label = fullscreen ? 'Exit fullscreen' : 'Expand app';
      displayButton.title = label;
      displayButton.setAttribute('aria-label', label);
      displayButton.innerHTML = icon(fullscreen ? 'shrink' : 'expand', 18);
    },
    dispose() {
      lifetime.abort();
      effects.dispose();
      pollRequest?.abort();
      clearTimeout(refreshTimer);
      clearTimeout(toastTimer);
      clearTimeout(resetTimer);
      root.replaceChildren();
    },
  };
}
