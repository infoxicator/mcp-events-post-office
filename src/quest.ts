import type { MissionId, QuestAction, QuestDrill, QuestMode, QuestSnapshot } from '../server/quest';
import { icon } from './art';

// Full MCP message for the JSON editor on the right of Message.
const tool = (name: string, args = {}) => JSON.stringify({
  method: 'tools/call',
  params: { name, arguments: { room: '{{office_room}}', ...args } },
}, null, 2);
// Name tools by the title Postman shows, with a "tool" suffix so players look under Message → Tools.
const toolTitle = (title: string) => `<b>${title}</b> tool`;
const run = (title: string) => `In <b>Message → Tools</b>, open the ${toolTitle(title)}`;
const events = (name: string) => `<b>Message → Events</b> → <code>${name}</code>`;
const variable = (field: string, name: string) => `<code>${field}</code> = <code>{{${name}}}</code>`;
const filterArgs = `In <b>Arguments</b>, set ${variable('room', 'office_filter_room')} and ${variable('subscription_key', 'office_subscription_key')}.`;
const roomArg = variable('room', 'office_room');
const lookJson = ['Check the counter', tool('look')] as const;

interface MissionGuide {
  speaker: 'Cooper' | 'Chief Dispatcher';
  briefing: string;
  /** A short "how this works" box for missions that introduce a new idea. */
  concept?: string;
  instructions: string[];
  recap: string;
  /** What the mission teaches about MCP Events itself, for any client: a visible lead and the wire details. */
  spec?: { lead: string; points: string[] };
  /** Alternative to typing variables: [tool title, arguments JSON]. */
  json?: readonly (readonly [string, string])[];
  drill?: readonly [QuestDrill, string];
  /** A second mission button, placed with %DRILL2%. */
  drill2?: readonly [QuestDrill, string];
}

const guides: Record<MissionId, MissionGuide> = {
  m1: {
    speaker: 'Chief Dispatcher',
    briefing: 'Your counter runs inside Postman. Open it, pin it, and keep it in view for the whole shift.',
    concept: '<b>Why you’re seeing this.</b> Running the <b>Start a post office shift</b> tool returned this app along with the room details. The request’s <b>After response</b> script saved those details as collection variables, so you can use them in the next steps.',
    instructions: [
      'In <b>Response → Preview</b>, click <b>Pin app so new events don\'t replace it</b>.',
      `${run('Check the counter')}. Set ${roomArg}, then <b>Run</b>.`,
    ],
    recap: 'Opening the post office returned this app and an <code>event_filter</code>. Your script saved it as <code>{{office_filter_room}}</code> and <code>{{office_subscription_key}}</code> for the next missions. Looking around started your shift.',
    json: [lookJson],
  },
  m2: {
    speaker: 'Cooper',
    briefing: 'I’m about to dock. Subscribe to arrivals and you’ll know the moment I land, without asking the server again.',
    instructions: [
      `${events('customer.status')}. Leave <code>delivery</code> on <code>push</code>.`,
      `${filterArgs} Click <b>Subscribe</b>.`,
      'Click %DRILL%. An <code>events / customer.status</code> row appears in the Response list. The server pushed it to you.',
    ],
    spec: {
      lead: 'MCP Events let a server tell a client that something happened, so the client doesn’t have to keep asking. The events under <b>Message → Events</b> come from <code>events/list</code>. With <b>push</b>, the client keeps one connection open and the server writes each event to it the moment it happens. It has the lowest delay, but it only works while the client stays connected.',
      points: [
        'A server that supports events advertises the <code>io.modelcontextprotocol/events</code> extension. Events need protocol version <code>2026-07-28</code>, which Postman negotiates when the version setting is <code>Auto</code>.',
        'Each entry in <code>events/list</code> has a <code>name</code>, a <code>description</code>, the <code>delivery</code> modes it supports (<code>push</code>, <code>poll</code>, <code>webhook</code>), an <code>inputSchema</code> for subscription arguments, and a <code>payloadSchema</code> for its data. This server has three: <code>customer.status</code>, <code>station.status</code>, and <code>office.incident</code>.',
        'Subscription arguments work as a filter. Here, <code>room</code> and <code>subscription_key</code> make sure you only receive your own room’s events.',
        'The client sends <code>events/stream</code> with the event <code>name</code> and <code>arguments</code>. The reply is a Server-Sent Events (SSE) stream instead of a single JSON response.',
        'The first message on the stream is <code>notifications/events/active</code>, which confirms the subscription.',
        'Each occurrence arrives as <code>notifications/events/event</code>. It carries an <code>eventId</code>, the event <code>name</code>, a <code>timestamp</code>, its <code>data</code>, and a <code>cursor</code> that marks its place in the event log.',
        'When nothing is happening, the server sends <code>notifications/events/heartbeat</code> (every 15 seconds by default, set with <code>heartbeatMs</code>) so the client knows the stream is still alive.',
        'Every notification includes the subscription ID in <code>_meta</code>, so a client with several streams can tell them apart.',
        'If the stream drops, the client reconnects with the last <code>cursor</code> it saw, and the server replays anything it missed before going live again.',
      ],
    },
    recap: '<b>Subscribe</b> opened an <code>events/stream</code> connection, and the server confirmed it with <code>notifications/events/active</code>. When Cooper arrived, the server wrote a <code>notifications/events/event</code> message to that open stream. Postman didn’t have to ask for it.',
    drill: ['summon-cooper', 'Summon Cooper'],
  },
  m3: {
    speaker: 'Chief Dispatcher',
    briefing: 'Take one order from the counter to dispatch. Your script remembers who ordered what, and the station.status event tells you when the order is ready.',
    instructions: [
      `${events('station.status')}. Set <code>delivery</code> to <code>poll</code>, fill the same two <b>Arguments</b>, and click <b>Subscribe</b>. Postman now asks the server for new station events every few seconds.`,
      `Run the ${toolTitle('Check the counter')} with ${roomArg}. The script saves a waiting customer’s order as <code>{{office_item}}</code>. Nobody waiting? Click <b>Ring Bell</b> and run it again.`,
      `Run the ${toolTitle('Start sorting an order')} with ${roomArg} and ${variable('item', 'office_item')}. The response says which station took the order and whose order it is. The script saves them as <code>{{office_order_station}}</code> and <code>{{office_order_customer_id}}</code>. Click that station on the counter once to skip the wait.`,
      `Within a few seconds, a poll brings back an <code>events / station.status</code> row with <code>state: ready</code>. Its <code>station</code> and <code>customer_id</code> match your order. Run the ${toolTitle('Hand over a ready order')} with ${roomArg} and ${variable('customer_id', 'office_order_customer_id')}. Be quick: an order on a Stamper or the Rocket Chute jams after 30 seconds.`,
      `Order jammed? Run the ${toolTitle('Clear a jammed station')} with ${roomArg} and ${variable('station', 'office_order_station')}, then start sorting again.`,
    ],
    spec: {
      lead: 'This time you used <b>poll</b>. No connection stays open: Postman asks the server “anything new?” every few seconds, so the ready event shows up on the next poll instead of instantly. Either way, events tell the client <i>when</i> to act, and tools are <i>how</i> it acts.',
      points: [
        '<code>events/poll</code> takes the event <code>name</code> and its <code>arguments</code>. The first poll has no <code>cursor</code>, so it starts from now and returns no old events.',
        'The response includes <code>events</code>, a <code>cursor</code> to send with the next poll, <code>hasMore</code> (more events are waiting, so poll again right away), and <code>nextPollMs</code> (how long to wait; this server asks for 3 seconds).',
        'Postman sends each poll with the cursor from the previous response, so no event comes back twice and none is skipped.',
        'One client can mix delivery modes. Your <code>customer.status</code> push stream and your <code>station.status</code> polls run side by side.',
        'The <code>station.status</code> payload includes the <code>station</code>, the <code>item</code>, a <code>state</code> of <code>ready</code> or <code>jammed</code>, and the <code>customer_id</code> of whoever ordered it. That’s everything needed for the next tool call, so a client never has to guess which event belongs to which order.',
        'Events are notifications, not requests. The client never replies to an event. It decides what to do and then makes an ordinary <code>tools/call</code>.',
        'This is how an AI agent can react to the world: it subscribes once, waits, and calls a tool when the right event arrives.',
      ],
    },
    recap: 'Each <code>events/poll</code> asked for <code>station.status</code> events since the last cursor. When one came back with the ready event, that was your cue to dispatch, so you didn’t have to keep checking the counter to see if it was done. Dispatch matched the ready item to its customer and paid Star Coins.',
    json: [lookJson, ['Start sorting an order', tool('process', { item: '{{office_item}}' })],
      ['Hand over a ready order', tool('dispatch', { customer_id: '{{office_order_customer_id}}' })],
      ['Clear a jammed station', tool('clear', { station: '{{office_order_station}}' })]],
  },
  m4: {
    speaker: 'Cooper',
    briefing: 'A space goose got onto the flight deck while nobody was watching for incidents. Rewind and catch what you missed.',
    concept: '<b>How cursors work.</b> The server keeps a log of recent events. A <b>cursor</b> is a bookmark in that log. In Mission 3, Postman started polling from now. Poll with an older cursor and the server returns everything after it, so a client that was offline can catch up.',
    instructions: [
      'Click %DRILL%. The app bookmarks the log just before the goose arrives and shows that cursor in step 3.',
      `${events('office.incident')}. Set <code>delivery</code> to <code>poll</code> and fill the same two <b>Arguments</b>.`,
      'Copy this cursor and paste it into <b>Subscription options → cursor</b>: %CURSOR% Then click <b>Subscribe</b>.',
      'The goose appears as <code>events / office.incident</code> in the Response list. You weren’t subscribed when it happened, and the server replayed it from your bookmark.',
    ],
    spec: {
      lead: 'A cursor lets a client pick up where it left off. Save the last cursor you saw, and the next <code>events/poll</code> returns everything since then, even events that happened while you weren’t subscribed.',
      points: [
        'This server’s cursors look like <code>instance:position</code>. Clients should treat them as opaque strings: store them and send them back without parsing them.',
        'Paste a cursor into <b>Subscription options → cursor</b> and Postman sends it with the first <code>events/poll</code>. After that, it uses the cursor from each response.',
        '<code>maxEvents</code> limits how many events come back per page, and <code>maxAgeMs</code> skips events older than a limit.',
        'Servers keep only recent history. If your cursor is older than what’s kept, the response sets <code>truncated: true</code> so you know you may have missed some events.',
        'Cursors work the same for push: <code>events/stream</code> with a cursor replays the missed events and then stays open.',
      ],
    },
    recap: '<code>events/poll</code> started from your cursor and returned every event logged after it, including the goose you missed. Postman keeps polling from the newest cursor the server sends back.',
    drill: ['goose-checkpoint', 'Trigger Space Goose'],
  },
  m5: {
    speaker: 'Chief Dispatcher',
    briefing: 'A stamper just jammed and a customer is running out of patience. Ignore them and they leave without paying. Calm them down, then fix the station.',
    instructions: [
      'Click %DRILL%. Two events fire: a customer starts <code>grumbling</code> and a station goes <code>jammed</code>.',
      `Run the ${toolTitle('Check the counter')} with ${roomArg}. The script saves the grumbling customer as <code>{{office_customer_id}}</code> and the jammed station as <code>{{office_jammed_station}}</code>.`,
      `Run the ${toolTitle('Talk to a customer')} with ${roomArg}, ${variable('customer_id', 'office_customer_id')}, and any friendly <code>text</code>. Speaking to the customer directly calms them and adds 15 seconds to their patience.`,
      `Run the ${toolTitle('Clear a jammed station')} with ${roomArg} and ${variable('station', 'office_jammed_station')}. The stuck item moves to the dead-letter airlock, and the station can sort again.`,
    ],
    spec: {
      lead: 'Events aren’t only for good news. Here they report problems, a jam and a customer losing patience, so the client can fix them before they get worse.',
      points: [
        'One event can carry several kinds of occurrence. <code>customer.status</code> has a <code>kind</code> of <code>arrived</code>, <code>grumbling</code>, or <code>left</code>.',
        'The <code>payloadSchema</code> from <code>events/list</code> tells clients which fields and values to expect, so they can branch on <code>kind</code> or <code>state</code> without guessing.',
        'Every occurrence has its own <code>eventId</code>. After a reconnect or a replay, a client can use it to skip events it has already handled.',
      ],
    },
    recap: 'The events told you what went wrong, and the tools fixed it. Speaking to the customer kept them from leaving, and clearing the station freed it to sort again.',
    json: [lookJson, ['Talk to a customer', tool('say', { customer_id: '{{office_customer_id}}', text: 'Thanks for waiting. I’m clearing the stamper now.' })],
      ['Clear a jammed station', tool('clear', { station: '{{office_jammed_station}}' })]],
    drill: ['jam-drill', 'Start Jam Drill'],
  },
  m6: {
    speaker: 'Chief Dispatcher',
    briefing: 'Push and poll need Postman to stay connected. A webhook doesn’t: the server calls a URL every time something happens, even when no client is connected. This is how backends and serverless functions get events. You need Postman Desktop for this bonus.',
    concept: '<b>How webhooks work.</b> The client gives the server a URL and a secret, and the server checks the URL before using it. After that, each event is an HTTP <code>POST</code> to the URL, signed with the secret so the receiver can tell it’s genuine. The <b>Webhook log</b> below shows every request the server sends.',
    instructions: [
      `${events('office.incident')}. Still subscribed from Mission 4? Hover <b>Subscribed</b> and click <b>Unsubscribe</b> first.`,
      'Set <code>delivery</code> to <code>webhook</code> and fill the same two <b>Arguments</b>. Leave <code>url</code> as it is: Postman fills in its own callback URL and signing secret. Click <b>Subscribe</b>.',
      'Before it agrees, the server sends a signed <b>challenge</b> to the callback, and Postman sends it back. That proves the URL really wants these events. It’s the first row in the Webhook log.',
      'Click %DRILL%. The server signs the event and sends it to the callback. Open its row in the Webhook log to see the signature headers. It also shows up as <code>events / office.incident</code> in the Response list.',
      'Now the important part. Click %DRILL2% and then click <b>Disconnect</b> in Postman within 10 seconds. The event still reaches the callback, because the server calls the URL directly. No MCP connection is needed.',
    ],
    spec: {
      lead: '<b>Webhook</b> reverses the direction: the server sends each event as an HTTP <code>POST</code> to a URL you registered. The subscription lives on the server, so events keep arriving while the client is offline.',
      points: [
        'The client calls <code>events/subscribe</code> with a <code>delivery.url</code> and a <code>delivery.secret</code> (<code>whsec_…</code>). Postman Desktop creates both for you.',
        'Before it accepts, the server sends a signed <code>{"type": "verification", "challenge": "…"}</code> request to the URL. The receiver has to send the <code>challenge</code> back. Without that check, anyone could point a server at someone else’s URL.',
        'Each delivery is signed with HMAC-SHA256 using the secret, in the <code>webhook-id</code>, <code>webhook-timestamp</code>, and <code>webhook-signature</code> headers (the Standard Webhooks format). The receiver checks the signature before it trusts the body.',
        'The receiver answers with any 2xx status to accept a delivery. If it doesn’t, this server retries after 1 and then 2 seconds. Answering <code>410 Gone</code> tells it to stop.',
        'Subscriptions expire. The response includes <code>refreshBefore</code>, and the client calls <code>events/subscribe</code> again before then to keep it. <code>events/unsubscribe</code> stops it right away.',
      ],
    },
    recap: 'You went through the whole webhook lifecycle: <code>events/subscribe</code>, the signed challenge, signed deliveries, and an event delivered with no connection open. Click <b>Connect</b> again whenever you like: the subscription ends by itself at <code>refreshBefore</code>, or right away with <code>events/unsubscribe</code>.',
    drill: ['webhook-ping', 'Fire Test Event'],
    drill2: ['webhook-offline', 'Fire in 10 seconds'],
  },
};

const deliveryModes = [
  ['push', 'events/stream', 'Lowest delay, but needs an open connection. Good for live UIs and agents during a session.'],
  ['poll', 'events/poll', 'Simplest to build. The client picks the timing, so events arrive a little later. Good for scripts, scheduled jobs, and clients that reconnect.'],
  ['webhook', 'events/subscribe', 'No connection needed, but you need a public HTTPS URL and must check signatures. Good for backends and serverless functions.'],
] as const;

export const questModeMarkup = `<div class="quest-mode" role="group" aria-label="Game mode" hidden>
  <button type="button" data-quest-mode="quest" aria-pressed="true" title="Guided missions that teach MCP Events, checked against your real MCP traffic">Quest</button>
  <button type="button" data-quest-mode="sandbox" aria-pressed="false" title="Free play: the same post office with no missions, checks, or hints">Sandbox</button>
</div>`;

/** Shown instead of the quest panel in Sandbox mode, so it's clear what changed. */
export const sandboxPanelMarkup = `<section class="side-panel sandbox-panel" aria-labelledby="sandbox-title">
  <header class="panel-top"><h2 id="sandbox-title">Sandbox</h2></header>
  <p><b>Free play.</b> It’s the same post office and the same MCP server as the Quest, without the missions.</p>
  <ul>
    <li><b>Quest</b> guides you through six missions. It checks your real MCP traffic to tick off each step and shows hints when something goes wrong.</li>
    <li><b>Sandbox</b> has no missions, checks, or hints. Trigger any event from <b>Controls</b>, the counter, or the event pills in <b>On the wire</b>, and call any tool from your MCP client.</li>
  </ul>
  <p>Your quest progress is kept while you play here.</p>
  <button type="button" class="button quest-main-button" data-quest-mode="quest">Back to Quest</button>
</section>`;

export const questPanelMarkup = '<section class="quest-panel" aria-labelledby="quest-title" hidden></section>';

interface QuestViewOptions {
  signal: AbortSignal;
  action: (action: QuestAction) => Promise<void>;
  copy: (value: string) => void;
  inspect: (cursor: number) => void;
}

export function mountQuest(root: HTMLElement, { signal, action, copy, inspect }: QuestViewOptions) {
  const panel = root.querySelector<HTMLElement>('.quest-panel')!;
  const mode = root.querySelector<HTMLElement>('.quest-mode')!;
  let snapshot: QuestSnapshot | undefined;
  let busy = true;
  let collapsed = false;
  let key = '';
  let copies: readonly (readonly [string, string, ...string[]])[] = [];

  function render() {
    const state = snapshot;
    mode.hidden = !state;
    panel.hidden = state?.mode !== 'quest';
    root.classList.toggle('has-quest', !panel.hidden);
    root.classList.toggle('is-sandbox', state?.mode === 'sandbox');
    for (const button of mode.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.questMode === state?.mode));
      button.disabled = busy;
    }
    if (!state || panel.hidden) return;

    const mission = state.missions.find(entry => entry.id === state.selectedMissionId)!;
    const guide = guides[mission.id];
    const graduation = state.graduated && mission.id === 'm6';
    const next = state.missions[mission.index];
    const guard = state.guardFeedback;
    const drawKey = JSON.stringify([state.rank, state.completedCount, state.missions, mission.id, guard, collapsed, graduation && state.totals]);
    if (drawKey !== key) {
      key = drawKey;
      const openDetails = new Set([...panel.querySelectorAll<HTMLDetailsElement>('details[data-quest-details]')]
        .filter(entry => entry.open).map(entry => entry.dataset.questDetails));
      const focus = panel.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.questFocus : undefined;
      const json = (guide.json ?? []).map(([title, value]) => [`Copy ${title} JSON`, value, title] as const);
      copies = [...(mission.checkpointCursor ? [['Copy Cursor', mission.checkpointCursor]] as const : []), ...json];
      const copyButton = (label: string, text = label, className = 'button') => {
        const index = copies.findIndex(([entry]) => entry === label);
        return `<button type="button" class="${className}" data-quest-copy="${index}" data-quest-focus="${label}" aria-label="${label}" title="${label}">${icon('copy', 13)}${text}</button>`;
      };
      // Mission buttons sit inside the step that asks for them, so they're never out of view.
      const drill = (entry?: readonly [QuestDrill, string], focus = 'drill') => entry
        ? `<button type="button" class="button quest-main-button quest-inline-button" data-quest-drill="${entry[0]}" data-quest-focus="${focus}">${entry[1]}</button>`
        : '';
      const drillButton = drill(guide.drill);
      const waiting = mission.offlineFiresAt && mission.offlineFiresAt > Date.now();
      const drill2Button = drill(guide.drill2, 'drill2') + (waiting ? ' <span class="quest-waiting" role="status">Firing soon. Disconnect now.</span>' : '');
      // Mission 4 shows the checkpoint cursor inside the step that uses it.
      const cursor = mission.checkpointCursor
        ? `<span class="quest-cursor-line"><code aria-label="Checkpoint cursor" class="quest-cursor">${escape(mission.checkpointCursor)}</code>${copyButton('Copy Cursor', '', 'icon-button')}</span>`
        : '<span class="quest-cursor-line"><i>appears after step 1</i><button type="button" class="icon-button" aria-label="Copy Cursor" title="Copy Cursor" disabled>' + icon('copy', 13) + '</button></span>';
      const details = (id: string, summary: string, body: string) =>
        `<details class="quest-more" data-quest-details="${id}"${openDetails.has(id) ? ' open' : ''}><summary>${summary}</summary>${body}</details>`;

      panel.innerHTML = `<header class="quest-top">
        <div class="quest-heading"><h2 id="quest-title">Workbench Quest</h2><span class="quest-rank">${icon('rank', 14)}${state.rank}</span></div>
        <div class="quest-progress" role="group" aria-label="Missions">
          ${state.missions.map(entry => `<button type="button" class="quest-pip" data-quest-select="${entry.id}" data-quest-focus="${entry.id}" data-status="${entry.status}" aria-pressed="${entry.id === mission.id}" title="${entry.title}" aria-label="Mission ${entry.index} · ${entry.title}${entry.bonus ? ' (bonus)' : ''} · ${entry.status}"${entry.status === 'locked' ? ' disabled' : ''}>${entry.status === 'completed' ? icon('check', 13) : entry.index}${entry.status === 'locked' ? icon('lock', 10) : entry.bonus ? '<span class="quest-bonus-dot" aria-hidden="true">★</span>' : ''}</button>`).join('')}
        </div>
        <button type="button" class="icon-button" data-quest-collapse data-quest-focus="collapse" aria-controls="quest-content" aria-expanded="${!collapsed}" aria-label="${collapsed ? 'Expand quest' : 'Collapse quest'}" title="${collapsed ? 'Expand quest' : 'Collapse quest'}">${icon('chevron', 15)}</button>
      </header>
      <div id="quest-content"${collapsed ? ' hidden' : ''}>
        ${guard ? `<aside class="quest-guard" role="status">
          <div><strong>Guard Feedback · ${escape(guard.title)}</strong><p>${escape(guard.message)}</p></div>
          <div class="quest-actions">
            ${guard.wireCursor ? `<button type="button" class="quiet-button" data-quest-wire="${guard.wireCursor}" data-quest-focus="guard-wire">Inspect in Wire log</button>` : ''}
            <button type="button" class="icon-button" data-quest-dismiss="${guard.id}" aria-label="Dismiss Guard Feedback">${icon('close', 15)}</button>
          </div>
        </aside>` : ''}
        ${graduation ? `<div class="quest-graduation">
          <span class="quest-medal">${icon('rank', 25)}</span>
          <div><h3>${state.bonusSkipped ? 'Quest graduation' : 'Galactic Postmaster'}</h3>
          <p>${state.bonusSkipped ? `Graduated as <strong>${state.rank}</strong>. The webhook bonus was skipped.` : 'All six missions complete.'}</p>
          ${state.bonusSkipped ? '' : `<p><b>What just happened on the wire?</b> ${guide.recap}</p>`}
          <h4 class="quest-modes-title">Pick a delivery mode</h4>
          <dl class="quest-modes">
            ${deliveryModes.map(([mode, method, when]) => `<div><dt><code>${mode}</code> · <code>${method}</code></dt><dd>${when}</dd></div>`).join('')}
          </dl>
          <dl class="quest-totals">${([
            [state.totals.coins, 'Star Coins'], [state.totals.pushed, 'Pushed'], [state.totals.polled, 'Polled'], [state.totals.webhooked, 'Webhooked'],
          ] as const).map(([count, label]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}</dl>
          <div class="quest-actions">${mission.wireMethodHint ? `<button type="button" class="button" data-quest-wire="${mission.wireMethodHint.cursor}">View in Wire log</button>` : ''}
            <button type="button" class="button quest-main-button" data-quest-reset data-quest-focus="replay">Replay Quest</button>
            <button type="button" class="button" data-quest-mode="sandbox">Switch to Sandbox</button>
          </div></div>
        </div>` : `<div class="quest-mission">
          <div class="quest-title"><h3>${mission.title}</h3>${mission.bonus ? '<span class="quest-bonus">Bonus</span>' : ''}</div>
          <p class="quest-brief"><b>${guide.speaker}</b> ${guide.briefing}</p>
          ${mission.status === 'completed' ? `<section class="quest-complete" role="status">
            <strong>${icon('check', 15)} Mission complete · ${mission.rank}</strong>
            <p><b>What just happened on the wire?</b> ${guide.recap}</p>
            <div class="quest-actions">
              <button type="button" class="button" data-quest-wire="${mission.wireMethodHint?.cursor}" data-quest-focus="success-wire">View in Wire log</button>
              ${next ? `<button type="button" class="button quest-main-button" data-quest-select="${next.id}" data-quest-focus="next">Next Mission →</button>` : ''}
            </div>
          </section>` : ''}
          ${guide.concept ? `<p class="quest-concept">${guide.concept}</p>` : ''}
          <ol class="quest-instructions" aria-label="Postman steps">
            ${guide.instructions.map(line => `<li>${line.replace('%CURSOR%', cursor).replace('%DRILL%', drillButton).replace('%DRILL2%', drill2Button)}</li>`).join('')}
          </ol>
          ${guide.json ? '<p class="quest-tip">To fill a field, type <code>{{</code> and pick the variable from the list.</p>' : ''}
          ${mission.id === 'm6' ? `<div class="quest-actions quest-copy-bar">
            ${mission.id === 'm6' ? '<button type="button" class="quiet-button" data-quest-skip>Skip Bonus (Graduate)</button>' : ''}
          </div>` : ''}
          ${mission.id === 'm6' ? webhookLog(mission.webhookLog ?? [], details) : ''}
          ${guide.spec ? `<section class="quest-spec" aria-label="How it works in MCP">
            <p><b>How it works in MCP.</b> ${guide.spec.lead}</p>
            ${details('spec', 'Messages on the wire', `<ul>${guide.spec.points.map(point => `<li>${point}</li>`).join('')}</ul>`)}
          </section>` : ''}
          ${json.length ? details('json', 'Prefer pasting JSON?', `<p>Copy the full message and paste it into the JSON editor on the right of <b>Message</b>, replacing what’s there, then click <b>Run</b>.</p>
            <div class="quest-actions">${json.map(([label, , title]) => copyButton(label, title)).join('')}</div>`) : ''}
          ${state.dev && mission.id !== 'm6' ? '<p class="quest-dev"><button type="button" class="quiet-button" data-quest-dev-skip>Dev: skip to Mission 6</button></p>' : ''}
          <section class="quest-progress-list" aria-label="Progress">
            <h4>Progress</h4>
            <ul class="quest-checklist" aria-label="Live checklist" aria-live="polite">
              ${mission.steps.map(step => `<li data-done="${step.done}"><span class="quest-check">${step.done ? icon('check', 11) : ''}</span><span class="sr-only">${step.done ? 'Done: ' : 'Pending: '}</span>${step.label}</li>`).join('')}
            </ul>
          </section>
        </div>`}
      </div>`;
      if (focus) {
        const target = [...panel.querySelectorAll<HTMLElement>('[data-quest-focus]')].find(entry => entry.dataset.questFocus === focus);
        (target ?? panel.querySelector<HTMLElement>('[data-quest-focus="next"]'))?.focus({ preventScroll: true });
      }
    }
    for (const button of panel.querySelectorAll<HTMLButtonElement>('button:is([data-quest-drill], [data-quest-skip], [data-quest-reset], [data-quest-mode], [data-quest-dismiss], [data-quest-select]:not([data-status="locked"]))')) {
      button.disabled = busy;
    }
  }

  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button || button.disabled) return;
    const data = button.dataset;
    if (data.questMode) void action({ action: 'mode', mode: data.questMode as QuestMode });
    else if ('questDevSkip' in data) void action({ action: 'dev-skip' });
    else if (data.questSelect) void action({ action: 'select', mission: data.questSelect as MissionId });
    else if (data.questDrill) void action({ action: 'drill', drill: data.questDrill as QuestDrill });
    else if (data.questCopy !== undefined) copy(copies[Number(data.questCopy)][1]);
    else if (data.questWire) inspect(Number(data.questWire));
    else if (data.questDismiss) void action({ action: 'dismiss-feedback', id: Number(data.questDismiss) });
    else if (data.questSkip !== undefined) void action({ action: 'skip-bonus' });
    else if (data.questReset !== undefined) void action({ action: 'reset' });
    else if (data.questCollapse !== undefined) {
      collapsed = !collapsed;
      render();
      panel.querySelector<HTMLElement>('[data-quest-collapse]')?.focus({ preventScroll: true });
    }
  }, { signal });

  return {
    paint(state: QuestSnapshot | undefined, unavailable: boolean) {
      snapshot = state;
      busy = unavailable;
      render();
    },
  };
}

function escape(value: string) {
  return value.replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!);
}

type Exchange = NonNullable<QuestSnapshot['missions'][number]['webhookLog']>[number];
const outcomes: Record<string, string> = {
  echoed: 'challenge echoed', delivered: 'delivered', declined: 'receiver asked to stop', retrying: 'no 2xx, retrying',
  failed: 'gave up', challenge_failed: 'challenge not echoed', connection_refused: 'connection refused',
  timeout: 'timed out', tls_error: 'TLS error', http_4xx: 'rejected (4xx)', http_5xx: 'server error (5xx)',
};
const explain = (entry: Exchange) =>
  entry.kind === 'verification'
    ? entry.outcome === 'echoed'
      ? 'The callback sent the <code>challenge</code> back, so the server accepted the subscription.'
      : 'The callback didn’t send the <code>challenge</code> back, so the server refused the subscription.'
    : entry.outcome === 'delivered'
      ? 'The callback answered with a 2xx status, so this delivery is done.'
      : entry.outcome === 'retrying'
        ? 'No 2xx answer. The server tries again after a short wait.'
        : 'The server stopped trying to deliver this event.';

/** Mission 6's view of the real HTTP requests the server sent to the callback. */
function webhookLog(entries: Exchange[], details: (id: string, summary: string, body: string) => string) {
  const rows = entries.map(entry => {
    let body = entry.body;
    try { body = JSON.stringify(JSON.parse(entry.body), null, 2); } catch { /* show as sent */ }
    const headers = Object.entries(entry.headers).map(([key, value]) => `${key}: ${value}`).join('\n');
    const summary = `<span class="quest-hook-kind" data-kind="${entry.kind}">${entry.kind === 'verification' ? 'Challenge' : 'Event'}</span>`
      + ` POST → <b>${entry.status ?? '—'}</b> ${escape(outcomes[entry.outcome] ?? entry.outcome)}${entry.attempt > 1 ? ` · attempt ${entry.attempt}` : ''}`;
    return `<li>${details(`hook-${entry.headers['webhook-id']}-${entry.attempt}`, summary, `<p>${explain(entry)} Sent to <code>${escape(entry.host)}</code>.</p>
      <pre aria-label="Signed request">${escape(headers)}\n\n${escape(body)}</pre>`)}</li>`;
  }).join('');
  return `<section class="quest-webhook-log" aria-label="Webhook log">
    <h4>Webhook log</h4>
    ${rows ? `<ul>${rows}</ul>` : '<p class="quest-empty">Nothing sent yet. Subscribe with webhook delivery and the challenge appears here.</p>'}
    ${details('signature', 'How to check a signature', `<ol>
      <li>Join <code>webhook-id</code>, <code>webhook-timestamp</code>, and the raw body with dots: <code>id.timestamp.body</code>.</li>
      <li>Compute HMAC-SHA256 of that text, using the secret’s bytes as the key. The bytes are the part after <code>whsec_</code>, base64-decoded.</li>
      <li>Base64-encode the result and compare it with the value after <code>v1,</code> in <code>webhook-signature</code>. Also reject old timestamps, so a captured request can’t be replayed later.</li>
    </ol><p>The signature proves the request came from someone who knows the secret and that nobody changed the body. Postman’s callback does this check for you.</p>`)}
  </section>`;
}
