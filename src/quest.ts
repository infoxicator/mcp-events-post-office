import type { MissionId, QuestAction, QuestDrill, QuestMode, QuestSnapshot } from '../server/quest';
import { icon } from './art';
import { afterResponseScript } from './quest-script';

const filter = JSON.stringify({ room: '{{office_filter_room}}', subscription_key: '{{office_subscription_key}}' }, null, 2);
const tool = (args = {}) => JSON.stringify({ room: '{{office_room}}', ...args }, null, 2);
const copyLook = ['Copy look JSON', tool()] as const;
const copyFilter = ['Copy Filter Vars', filter] as const;
const useFilter = 'In <b>Arguments</b>, enter <code>{{office_filter_room}}</code> for <code>room</code> and <code>{{office_subscription_key}}</code> for <code>subscription_key</code>.';
const timeline = (channel: string) => `In <b>Response → Timeline</b>, open <code>events / ${channel}</code> and select <b>JSON</b>`;
const events = 'In <b>Message → Capabilities → Events</b>';

interface MissionGuide {
  speaker: 'Cooper' | 'Chief Dispatcher';
  briefing: string;
  instructions: string[];
  recap: string;
  copies?: readonly (readonly [string, string])[];
  drill?: readonly [QuestDrill, string];
}

const guides: Record<MissionId, MissionGuide> = {
  m1: {
    speaker: 'Chief Dispatcher',
    briefing: 'Your counter travels with your MCP Request. Open it in Preview and keep it pinned while you work the shift.',
    instructions: [
      'Save the MCP Request in a <b>Collection</b>. Choose <b>HTTP</b>, enter the root <code>/mcp</code> URL, and set <b>Settings → MCP protocol version</b> to <code>Auto</code> or <code>2026-07-28</code>.',
      'Paste the starter script into <b>Scripts → After response</b>. It saves values with <code>pm.collectionVariables.set(...)</code> so the Events form can validate <b>Arguments</b>. Run-local <code>pm.variables.set(...)</code> values are unavailable to that form.',
      'Click <b>Connect</b>. In <b>Message → Capabilities → Tools</b>, select <code>open_post_office</code> and click <b>Run</b>. In <b>Response → Preview</b>, click <b>Pin app so new events don\'t replace it</b>.',
      'Select <code>look</code>, paste its JSON, and click <b>Run</b>. The app and the counter stay in the same request tab.',
    ],
    recap: 'The tools/call result opened the room, and the After response script can carry its filter into later requests. look clocked you in.',
  },
  m2: {
    speaker: 'Cooper',
    briefing: 'One Star Postcard, please. Subscribe to arrivals and I’ll dock as soon as you ring me in.',
    instructions: [
      `${events}, select <code>postoffice.customer</code> and set <code>delivery</code> to <code>push</code>.`,
      `${useFilter} Click <b>Subscribe</b> and wait for <b>Subscribed</b>.`,
      `Click <b>Summon Cooper</b> here. ${timeline('postoffice.customer')} to find <code>kind: "arrived"</code>.`,
    ],
    recap: 'events/stream opened an SSE connection. The server sent an arrived occurrence over that active stream.',
    copies: [copyFilter],
    drill: ['summon-cooper', 'Summon Cooper'],
  },
  m3: {
    speaker: 'Chief Dispatcher',
    briefing: 'Work one order from the counter to dispatch. Your script supplies the item and customer, and the timer tells you when to collect it.',
    instructions: [
      `${events}, subscribe to <code>sorting.timer</code> with <code>delivery</code> set to <code>push</code>. ${useFilter}`,
      'In <b>Message → Capabilities → Tools</b>, <b>Run</b> <code>look</code> to refresh the item and customer. If the counter is empty, click <b>Ring Bell</b> and run <code>look</code> again.',
      `Run <code>process</code>. ${timeline('sorting.timer')} to confirm <code>state: "ready"</code>. Click the active station on the counter to fast-forward its timer.`,
      'Run <code>dispatch</code> with the customer ID from the same <code>look</code> response.',
    ],
    recap: 'The sorting.timer push gave you the ready signal. dispatch matched the order to that station and credited Star Coins.',
    copies: [copyLook, ['Copy process JSON', tool({ item: '{{office_item}}' })],
      ['Copy dispatch JSON', tool({ customer_id: '{{office_customer_id}}' })], copyFilter],
  },
  m4: {
    speaker: 'Cooper',
    briefing: 'A space goose just got onto the flight deck. Keep the street stream quiet, then fetch the occurrence you missed.',
    instructions: [
      `${events}, make sure <code>street.happening</code> has no push subscription. Hover <b>Subscribed</b> for <b>Unsubscribe</b>.`,
      'Click <b>Trigger Space Goose</b>, then <b>Copy Cursor</b>. The checkpoint is captured just before the goose event.',
      `Select <code>street.happening</code> and set <code>delivery</code> to <code>poll</code>. ${useFilter}`,
      `Paste the cursor literally into <b>Subscription options → cursor</b>, then click <b>Subscribe</b>. ${timeline('street.happening')} to find the replayed goose.`,
    ],
    recap: 'events/poll returned the retained occurrence after your checkpoint, even though you missed it live.',
    copies: [copyFilter],
    drill: ['goose-checkpoint', 'Trigger Space Goose'],
  },
  m5: {
    speaker: 'Chief Dispatcher',
    briefing: 'A customer is getting impatient and a stamper is jammed. Use the latest counter state to recover both.',
    instructions: [
      'Click <b>Start Jam Drill</b>. It fires <code>postoffice.customer</code> with <code>kind: "grumbling"</code> and <code>sorting.timer</code> with <code>state: "jammed"</code>.',
      'In <b>Message → Capabilities → Tools</b>, <b>Run</b> <code>look</code>. The script prefers a grumbling customer and saves the first jammed station.',
      'Run <code>say</code> with <code>{{office_customer_id}}</code> so the response shows <code>soothed: true</code>. Run <code>clear</code> with <code>{{office_jammed_station}}</code> to reopen the station.',
    ],
    recap: 'say soothed the waiting customer. clear freed the jammed station and moved its item to the dead-letter airlock.',
    copies: [copyLook, ['Copy say JSON', tool({ customer_id: '{{office_customer_id}}', text: 'Thanks for waiting. I’m clearing the stamper now.' })],
      ['Copy clear JSON', tool({ station: '{{office_jammed_station}}' })]],
    drill: ['jam-drill', 'Start Jam Drill'],
  },
  m6: {
    speaker: 'Chief Dispatcher',
    briefing: 'Deliver one signed occurrence to an HTTP callback. This bonus needs Postman Desktop’s managed callback or your own HTTPS forwarder.',
    instructions: [
      `${events}, choose <code>street.happening</code> and set <code>delivery</code> to <code>webhook</code>. ${useFilter}`,
      'In <b>Subscription options</b>, leave <code>url</code> blank in Postman Desktop and click <b>Subscribe</b>. Wait for <b>Setting up a Postman callback URL…</b> to finish.',
      'For a custom forwarder, set <code>url</code> to <code>{{office_callback_url}}</code> and provide its <code>whsec_</code> signing secret. The callback must echo the signed verification challenge and return a successful response for the occurrence.',
      `After <b>Subscribed</b>, click <b>Fire Test Event</b>. ${timeline('street.happening')} to inspect the callback payload.`,
    ],
    recap: 'The callback echoed the verification challenge. The server then signed the occurrence and recorded a successful HTTP delivery.',
    copies: [copyFilter, ['Copy Callback Variable', '{{office_callback_url}}']],
    drill: ['webhook-ping', 'Fire Test Event'],
  },
};

export const questModeMarkup = `<div class="quest-mode" role="group" aria-label="Game mode" hidden>
  <button type="button" data-quest-mode="quest" aria-pressed="true">Quest</button>
  <button type="button" data-quest-mode="sandbox" aria-pressed="false">Sandbox</button>
</div>`;

export const questPanelMarkup = '<section class="quest-panel" aria-labelledby="quest-title" hidden></section>';

interface QuestViewOptions {
  room: string;
  endpoint: string;
  signal: AbortSignal;
  action: (action: QuestAction) => Promise<void>;
  copy: (value: string) => void;
  inspect: (cursor: number) => void;
}

export function mountQuest(root: HTMLElement, { room, endpoint, signal, action, copy, inspect }: QuestViewOptions) {
  const panel = root.querySelector<HTMLElement>('.quest-panel')!;
  const mode = root.querySelector<HTMLElement>('.quest-mode')!;
  let snapshot: QuestSnapshot | undefined;
  let busy = true;
  let collapsed = false;
  let key = '';
  let copies: readonly (readonly [string, string])[] = [];

  function render() {
    const state = snapshot;
    mode.hidden = !state;
    panel.hidden = state?.mode !== 'quest';
    root.classList.toggle('has-quest', !panel.hidden);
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
      const scriptOpen = panel.querySelector<HTMLDetailsElement>('.quest-script')?.open;
      const focus = panel.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.questFocus : undefined;
      copies = mission.id === 'm1' ? [
        ['Copy /mcp URL', endpoint], ['Copy After response script', afterResponseScript],
        ['Copy open_post_office JSON', JSON.stringify({ room }, null, 2)], copyLook,
      ] : guide.copies ?? [];
      if (mission.checkpointCursor) copies = [['Copy Cursor', mission.checkpointCursor], ...copies];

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
          <div class="quest-columns">
            <section aria-label="Live checklist"><ul class="quest-checklist" aria-live="polite">
              ${mission.steps.map(step => `<li data-done="${step.done}"><span class="quest-check">${step.done ? icon('check', 13) : ''}</span><span class="sr-only">${step.done ? 'Done: ' : 'Pending: '}</span>${step.label}</li>`).join('')}
            </ul></section>
            <section aria-label="Postman Workbench steps"><ol class="quest-instructions">
              ${guide.instructions.map(line => `<li>${line}</li>`).join('')}
              ${mission.id === 'm1' ? `<li>Opened this room in a browser first? Use the copied <code>open_post_office</code> JSON to join it. If using the room-scoped endpoint instead, open <b>Message → Capabilities → Events</b> to list events and run <code>look</code> with <code>{}</code> to capture the same variables.</li>` : ''}
            </ol></section>
          </div>
          ${mission.id === 'm4' ? '<p class="quest-note">Paste <code>cursor</code> as a literal value. <code>{{variables}}</code> resolve in tool and event arguments, the event name, and <code>webhook.url</code>. Use literals for <code>cursor</code>, <code>heartbeatMs</code>, <code>maxAgeMs</code>, <code>maxEvents</code>, <code>ttlMs</code>, and <code>receiverPort</code>.</p>' : ''}
          <div class="quest-actions quest-copy-bar">
            ${guide.drill ? `<button type="button" class="button quest-main-button" data-quest-drill="${guide.drill[0]}" data-quest-focus="drill">${guide.drill[1]}</button>` : ''}
            ${mission.id === 'm4' && !mission.checkpointCursor ? '<button type="button" class="button" disabled>Copy Cursor</button>' : ''}
            ${copies.map(([label], index) => `<button type="button" class="button" data-quest-copy="${index}" data-quest-focus="${label}">${icon('copy', 13)}${label}</button>`).join('')}
            ${mission.checkpointCursor ? `<code aria-label="Checkpoint cursor" class="quest-cursor">${escape(mission.checkpointCursor)}</code>` : ''}
            ${mission.id === 'm6' ? '<button type="button" class="quiet-button" data-quest-skip>Skip Bonus (Graduate)</button>' : ''}
          </div>
          ${mission.id === 'm1' ? `<details class="quest-script"${scriptOpen ? ' open' : ''}>
            <summary>Starter script for After response</summary>
            <p>Using an active Environment? Change <code>pm.collectionVariables</code> to <code>pm.environment</code>.</p>
            <pre tabindex="0">${escape(afterResponseScript)}</pre>
          </details>` : ''}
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
