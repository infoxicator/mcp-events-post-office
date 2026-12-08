# Postman Space Post Office

An interactive **MCP Events** test server and **MCP App**, set behind an orbital mail counter.

Customers — including **Cooper** — float up to the docking pads with postcards, parcels, Webhook Zap-Grams, and Rocket Capsules. Behind the counter sits a **Postmanaut** clerk: any AI agent (or scripted client) that subscribes to MCP Events, wakes up when something happens, and works the counter through MCP tools.

- **Live app:** [mcp-events-post-office.vercel.app](https://mcp-events-post-office.vercel.app)
- **MCP endpoint:** `https://mcp-events-post-office.vercel.app/mcp`

![Postman Space Post Office during a live three-stream shift with Postmanaut, Cooper, active sorting timers, and Star Coins](docs/screenshots/hero-space-post-office.png)

Inspired by the [MCP Events Test Kitchen](https://huggingface.co/spaces/olaservo/mcp-events-test-kitchen), reimagined with Postman's space theme and extended with a full **MCP App** widget and **signed webhook** delivery.

---

## Try it in 10 seconds

1. Open [mcp-events-post-office.vercel.app](https://mcp-events-post-office.vercel.app) — you'll land in a fresh shareable room (for example, `orbit-parcel-76`).
2. Click **Launch Stand-in** to put a built-in scripted clerk on duty over real MCP push streams for five minutes.
3. Click **Ring Bell**, **Mail Shuttle**, **Space Goose**, **Meteor Rain**, or **Power Flicker** — then expand **Wire log** at the bottom to watch real `events/stream`, `notifications/events/event`, and `tools/call` frames fly past.

---

## Play the Postman Workbench Quest

Use one **MCP Request** tab for the counter app, scripts, and all three event delivery modes.

1. Save the request in a **Collection**. Select **HTTP** and enter the root endpoint `https://mcp-events-post-office.vercel.app/mcp`, or `http://127.0.0.1:5277/mcp` when running the server locally. In **Settings → MCP protocol version**, select `Auto` or `2026-07-28`.
2. Paste the starter script below into **Scripts → After response**. It uses `pm.collectionVariables.set(...)` because the Events form validates **Arguments** using Collection or active Environment variables. Run-local `pm.variables.set(...)` values are unavailable to that form. To use an active Environment, change `const scope = pm.collectionVariables` to `const scope = pm.environment`.
3. Click **Connect**. In **Message → Capabilities → Tools**, select `open_post_office` and click **Run**. In **Response → Preview**, click **Pin app so new events don't replace it**. Keep the root endpoint connected during the quest so the Preview stays pinned.
4. Select **Quest** and follow the missions in the pinned app. If you started in a standalone room, pass its copied `{"room":"<slug>"}` arguments to `open_post_office` to attach to the same room. If you use the room-scoped `/r/<room>/mcp` endpoint, open **Message → Capabilities → Events** to list events and run `look` with `{}` to capture the same variables.

<details>
<summary>Starter script for Scripts → After response</summary>

```js
// Save the MCP Request in a Collection before running this script.
const scope = pm.collectionVariables;
const result = pm.response.result;
const params = pm.request.params;
const name = params && params.name;

function save(key, value) {
    if (typeof value === "string" && value) scope.set(key, value);
    else scope.unset(key);
}

if (pm.request.method === "tools/call" &&
    (name === "open_post_office" || name === "look")) {
    let data = result && result.structuredContent;
    if (!data && name === "look") {
        const part = result && result.content &&
            result.content.find(entry => entry.type === "text");
        try { data = part && JSON.parse(part.text); }
        catch { data = undefined; }
    }

    pm.test(name + " returned the room data", () => {
        pm.expect(Boolean(result && !result.isError && data && data.room)).to.equal(true);
        if (name === "open_post_office") {
            pm.expect(data.event_filter).to.have.property("subscription_key");
        } else {
            pm.expect(data.customers).to.be.an("array");
            pm.expect(data.stations).to.be.an("array");
        }
    });

    if (result && !result.isError && data) {
        const previousRoom = scope.get("office_room");
        save("office_room", data.room);
        if (data.endpoint || data.room !== previousRoom) {
            save("office_endpoint", data.endpoint);
        }
        if (data.event_filter || data.room !== previousRoom) {
            save("office_filter_room", data.event_filter && data.event_filter.room);
            save("office_subscription_key", data.event_filter && data.event_filter.subscription_key);
        }

        if (name === "look") {
            const customers = Array.isArray(data.customers) ? data.customers : [];
            const customer = customers.find(entry => entry.mood === "grumbling") ||
                customers.find(entry => entry.mood === "waiting") || customers[0];
            const stations = Array.isArray(data.stations) ? data.stations : [];
            const jammed = stations.find(station => station.status === "jammed");
            save("office_customer_id", customer && customer.id);
            save("office_item", customer && customer.item);
            save("office_jammed_station", jammed && jammed.id);
        }
    }
}
```

</details>

| Mission | What to do |
| --- | --- |
| 1. Launch & Pin the App | Run `open_post_office`, pin the app, and run `look` with `{"room":"{{office_room}}"}` to clock in. |
| 2. Wire Variables to Push | In **Message → Capabilities → Events**, choose `postoffice.customer` and set `delivery` to `push`. In **Arguments**, enter `{{office_filter_room}}` for `room` and `{{office_subscription_key}}` for `subscription_key`. Click **Subscribe**, then **Summon Cooper** in the app. |
| 3. Scripted Tool Loop | Subscribe to `sorting.timer` with `delivery` set to `push` and the same **Arguments**. Run `look`, then `process` with `{{office_item}}`. Wait for `state: "ready"`, then run `dispatch` with `{{office_customer_id}}`. |
| 4. Cursor Time Travel | Keep `street.happening` unsubscribed. Click **Trigger Space Goose**, then **Copy Cursor**. Set `delivery` to `poll`, fill in **Arguments**, paste the literal cursor into **Subscription options → cursor**, and click **Subscribe** to replay the event. |
| 5. Station Jam Drill | Click **Start Jam Drill**, then run `look` again. Run `say` with `{{office_customer_id}}` and `clear` with `{{office_jammed_station}}`. |
| 6. Signed Webhooks Boss | Set `delivery` to `webhook` on `street.happening` and enter the same **Arguments**. Leave `url` blank in Postman Desktop to use the managed callback (**Setting up a Postman callback URL…**), or use `{{office_callback_url}}` with your own HTTPS forwarder and signing secret. Click **Fire Test Event** after **Subscribed**. Choose **Skip Bonus (Graduate)** if the callback is unavailable. |

In **Response → Timeline**, select an `events / <event name>` row and open **JSON** to inspect the occurrence. Hover **Subscribed** to reveal **Unsubscribe**. Postman resolves variables in tool and event arguments, event names, and `webhook.url`. Use literal values for `cursor`, `heartbeatMs`, `maxAgeMs`, `maxEvents`, `ttlMs`, and `receiverPort`.

The checklist advances from real tool and event traffic. Use **Inspect in Wire log** to open the frame behind a hint. **Sandbox** hides the campaign and pauses quest tracking. **Replay Quest** resets the campaign in the current room, including its quest totals, while existing connections stay open.

---

## How it works

Traditional MCP servers wait for a model to ask. **MCP Events** flips that around: the server pushes asynchronous events whenever the world changes, waking the agent only when there is work to do.

```mermaid
flowchart LR
    Clients["MCP Clients & Hosts<br/>ChatGPT Work · fast-agent · OpenCode · clerk.py"]
    Server["Space Post Office Server<br/>/mcp · /r/:room/mcp"]
    Room["Authoritative Room<br/>Customers · Stations · Timers · Chaos"]
    Widget["MCP App Widget<br/>ui://mcp-events-post-office/counter-v1.html"]
    Web["Standalone Browser UI<br/>/r/:room"]

    Server -->|"SSE push (events/stream)<br/>Cursor poll (events/poll)<br/>Signed webhooks (events/subscribe)"| Clients
    Clients -->|"Wake & act via Streamable HTTP<br/>look · process · dispatch · clear · say"| Server
    Server <-->|"Read & mutate state"| Room
    Server -->|"open_post_office"| Widget
    Room <-->|"Live state, triggers & wire log"| Widget
    Room <-->|"Live state, triggers & wire log"| Web
```

### The orbital counter & clerk loop

Every room runs an independent in-memory shift with **four docking pads**, **four sorting stations**, and **six space mail items**:

| Station | Mail items | Timer | Can jam? |
| --- | --- | --- | --- |
| **Zero-G Scale** (`scale`) | `postcard` (Star Postcard, 8s) | 8 s | No — never jams |
| **Stamper 1 & 2** (`press-1`, `press-2`) | `airmail` (15s), `parcel` (18s), `webhook_gram` (20s), `collection_crate` (30s) | 15–30 s | Yes — jams if left ready for 30 s |
| **Rocket Chute** (`chute`) | `express_tube` (Rocket Capsule, 25s) | 25 s | Yes — jams if left ready for 30 s |

When an event wakes the clerk, the core loop is simple:

1. Call **`look`** to see who is waiting, what is sorting, and what other clerks recently said aloud (`heard`).
2. Call **`process`** to start a waiting customer's mail item on a matching free station.
3. Call **`dispatch`** as soon as a station finishes (`ready`) to hand the mail over and earn **Star Coins**.
4. Call **`clear`** if a stamper or chute jams (`jammed`). Cleared items drop into the **Dead-Letter Airlock Bin** — three discarded items attract **Space Moths**.
5. Call **`say`** to greet customers or calm a grumbling visitor (buying extra patience) and coordinate if multiple clerks join the same room.

---

## Testing & triggering all 3 MCP event types

This project doubles as a live **MCP Events test bench**. Instead of waiting around for timers to expire, you can inspect and fire any of the three event channels directly from the UI:

| Event channel | What it means | How to trigger it in the UI |
| --- | --- | --- |
| **`postoffice.customer`** | A visitor arrives (`arrived`), runs low on patience (`grumbling`), or gives up (`left`). | Click **Ring Bell** or **Mail Shuttle**, or open the `postoffice.customer` pill in **On the wire** for one-click **Arrived**, **Grumbling**, and **Left** triggers. |
| **`sorting.timer`** | A station finishes sorting (`ready`) or overheats from sitting too long (`jammed`). | Click any active station directly on the counter to fast-forward its timer, or open the `sorting.timer` pill in **On the wire** for one-click **Ready** and **Jammed** triggers. |
| **`street.happening`** | Something disrupts the shift: `goose`, `rush`, `rain`, `flicker`, `moths`, `fresh_shift`, or `closing`. | Use the **Controls** buttons (**Space Goose**, **Mail Shuttle**, **Meteor Rain**, **Power Flicker**) or open the `street.happening` pill in **On the wire**. |

Click any pill in **On the wire** to see its meaning, event kinds, example JSON payload, live stream/webhook counts, cursor, and one-click test triggers. Expand **Wire log** to inspect the raw JSON-RPC frames in real time (toggle **Heartbeats** to include keepalives and empty polls).

![On the wire event channel inspector showing example JSON, live cursor, and one-click triggers above the live MCP Wire log](docs/screenshots/event-inspector-triggers.png)

---

## Using it as an MCP App

Calling `open_post_office` returns both the room's event filter and an **MCP Apps** UI resource (`ui://mcp-events-post-office/counter-v1.html`), so compatible hosts render the live orbital counter right inside the conversation.

### Local MCP App host

Run the built-in dual-origin `AppBridge` host (office on `:5277`, host on `:5278`, isolated sandbox iframe on `:5279`):

```sh
npm run demo:mcp
```

Open [http://127.0.0.1:5278](http://127.0.0.1:5278) (or append `?room=orbit-parcel-42` to attach to an existing room).

![Sandboxed local MCP Host rendering the embedded Postman Space Post Office widget via AppBridge](docs/screenshots/mcp-app-host.png)

You can move all three ports with `PORT`, override the host port with `MCP_HOST_PORT`, or point the local host at a remote deployment:

```sh
MCP_SERVER_URL=https://mcp-events-post-office.vercel.app/mcp npm run mcp:host
```

---

## Connect a clerk (MCP clients)

Every room exposes a scoped MCP endpoint (`/r/<room>/mcp`) as well as the root `/mcp` endpoint for MCP Apps hosts. Copy the ready-made command for your room from the **Connect** card in the sidebar:

- **ChatGPT Work (MCP App + Signed Webhooks):** Connect `https://mcp-events-post-office.vercel.app/mcp`. Ask ChatGPT to call `open_post_office`, subscribe to `postoffice.customer`, `sorting.timer`, and `street.happening` using the exact `event_filter` returned by the tool, and work the counter with `look`, `process`, `dispatch`, `clear`, and `say`.
- **fast-agent (SEP-3415 Push / Poll):** Connect the room URL `/r/<room>/mcp` with `protocol_mode: modern`, then subscribe to `postoffice.customer`, `sorting.timer`, and `street.happening` via `/events subscribe`. ([fast-agent MCP Events docs](https://fast-agent.ai/mcp/events/))
- **OpenCode (Push Automations):** Run `opencode mcp add postoffice --url <room-mcp-url>` and create a push automation for each of the three events. ([OpenCode MCP docs](https://opencode.ai/docs/mcp-servers/#setup))
- **Python stand-in (`clerk.py`):** Zero-dependency script speaking raw MCP `2026-07-28` over HTTP. Download it from `/clerk.py` or run it from this repo:
  ```sh
  uv run public/clerk.py https://mcp-events-post-office.vercel.app/r/<room>/mcp
  # Add --poll to test cursor-based polling instead of SSE push streams
  ```

---

## MCP protocol reference

The server implements **both**:
- **SEP-3415 (`io.modelcontextprotocol/events`, protocol `2026-07-28`)** — `server/discover`, `events/list`, `events/stream` (SSE push with `active`, `event`, `heartbeat`, and cursor replay), `events/poll` (cursor pagination), and `events/subscribe` / `events/unsubscribe` (HMAC-SHA256 signed webhooks with challenge verification).
- **Legacy / ChatGPT Work MCP Events** — advertises `capabilities.events = {}` on `initialize` and handles `events/list`, `events/subscribe`, and `events/unsubscribe` without requiring `2026-07-28` headers.

| Tool | Description |
| --- | --- |
| `open_post_office({ room? })` | Creates or opens a room, renders the MCP App widget, and returns the room URL, MCP endpoint, event names, and `event_filter`. |
| `look({ room? })` | Starts a clerk shift and returns waiting customers, station timers, mail catalog, score, dead-letter pile, and `heard` lines. |
| `process({ item, room? })` | Starts sorting a mail item on an available matching station (`scale`, `press`, or `chute`). |
| `dispatch({ customer_id, room? })` | Delivers a ready item to its waiting customer and awards Star Coins. |
| `clear({ station, room? })` | Clears a jammed or unwanted item off a station into the Dead-Letter Airlock Bin. |
| `say({ text, customer_id?, room? })` | Speaks aloud at the counter (recorded in `heard` for multi-clerk coordination) and restores patience for the named customer. |

---

## Run locally & verify

Requires **Node.js 22+**.

```sh
npm ci
npm run dev          # Standalone dashboard + MCP server at http://127.0.0.1:5277
npm run demo:mcp     # Build + local dual-origin MCP App host at http://127.0.0.1:5278
```

For production builds (`npm run build && npm start`), set `HOST` and `PORT` as needed. Behind a reverse proxy, forward `X-Forwarded-Proto` and `X-Forwarded-Host` (or set `POST_OFFICE_ORIGIN`) so widget links and CSP headers match your public HTTPS origin. Rooms live in memory and reset on container restart.

```sh
npm run build        # Typecheck + standalone, single-file MCP App, and MCP Host bundles
npm test             # 49 Vitest unit & protocol tests (push, poll, webhooks, triggers)
npm run test:mcp     # 6 Playwright E2E tests (MCP App sandbox, live wire log, shared rooms)
```
