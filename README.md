# Postman Space Post Office

An interactive **MCP Events** test server and **MCP App**, set behind an orbital mail counter.

Customers — including **Cooper** — float up to the docking pads with postcards, parcels, Webhook Zap-Grams, and Rocket Capsules. Behind the counter sits a **Postmanaut** clerk: any AI agent (or scripted client) that subscribes to MCP Events, wakes up when something happens, and works the counter through MCP tools.

- **Live app:** [mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai](https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai)
- **MCP endpoint:** `https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai/mcp`

![Postman Space Post Office during a live three-stream shift with Postmanaut, Cooper, active sorting timers, and Star Coins](docs/screenshots/hero-space-post-office.png)

Inspired by the [MCP Events Test Kitchen](https://huggingface.co/spaces/olaservo/mcp-events-test-kitchen), reimagined with Postman's space theme and extended with a full **MCP App** widget and **signed webhook** delivery.

---

## Try it in 10 seconds

1. Open [mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai](https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai) — you'll land in a fresh shareable room (for example, `orbit-parcel-76`).
2. Click **Launch Stand-in** to put a built-in scripted clerk on duty over real MCP push streams for five minutes.
3. Click **Ring Bell**, **Mail Shuttle**, **Space Goose**, **Meteor Rain**, or **Power Flicker** — then expand **Wire log** at the bottom to watch real `events/stream`, `notifications/events/event`, and `tools/call` frames fly past.

---

## Play the Postman Workbench Quest

Use one **MCP Request** tab for the counter app, scripts, and all three event delivery modes. The quest assumes you start from a collection with a saved **Space Post Office** MCP request: **HTTP**, the root endpoint `https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai/mcp` (or `http://127.0.0.1:5277/mcp` locally), and the starter script below in **Scripts → After response**.

1. Open the request and click **Connect**.
2. In **Message → Tools**, open the **Start a post office shift** tool, leave `room` empty, and click **Run**. To return to the same room later, run it with `room` = `{{office_room}}`; leaving it empty starts a new room.
3. In **Response → Preview**, click **Pin app so new events don't replace it**, then follow the missions in the pinned app.

To fill a tool or event field, type `{{` and pick the variable from the list. You can also copy each mission's JSON from **Prefer pasting JSON?** and paste it into the JSON editor on the right of **Message**.

<details>
<summary>Setting up the request yourself? Starter script for Scripts → After response</summary>

Save the request in a collection first. The script uses `pm.collectionVariables` because the **Events** form reads collection or active Environment variables. To use an Environment, change `pm.collectionVariables` to `pm.environment`.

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

// Remember whose order went onto which station, so Hand over and Clear use the right IDs.
if (pm.request.method === "tools/call" && name === "process") {
    const station = result && !result.isError && result.structuredContent;
    pm.test("process put the order on a station", () => {
        pm.expect(Boolean(station && station.id)).to.equal(true);
    });
    if (station && station.id) {
        save("office_order_station", station.id);
        save("office_order_customer_id", station.customerId);
    }
}
```

</details>

| Mission | What to do |
| --- | --- |
| 1. Launch & Pin the App | Open the post office, pin the app, then run the **Check the counter** tool with `room` = `{{office_room}}`. |
| 2. Wire Variables to Push | **Message → Events** → `customer.status`, leave `delivery` on `push`. In **Arguments**, set `room` = `{{office_filter_room}}` and `subscription_key` = `{{office_subscription_key}}`. Click **Subscribe**, then **Summon Cooper** in the app. The server pushes the arrival to you. |
| 3. Scripted Tool Loop | Subscribe to `station.status` with the same arguments, but set `delivery` to `poll`. Postman polls every few seconds. Run the **Check the counter** tool, then the **Start sorting an order** tool with `item` = `{{office_item}}`. The script saves the order's station and customer as `{{office_order_station}}` and `{{office_order_customer_id}}`. When a `station.status` event with `state: ready` arrives for that station, run the **Hand over a ready order** tool with `customer_id` = `{{office_order_customer_id}}`. Stamper and Rocket Chute orders jam after 30 seconds; if that happens, run the **Clear a jammed station** tool with `station` = `{{office_order_station}}`. Every tool call also needs `room` = `{{office_room}}`. |
| 4. Cursor Time Travel | A cursor is a bookmark in the server's event log. Click **Trigger Space Goose** to bookmark the log just before a goose event. On `office.incident`, set `delivery` to `poll`, fill **Arguments**, paste the copied cursor into **Subscription options → cursor**, and click **Subscribe**. The server replays the goose you missed. |
| 5. Station Jam Drill | Click **Start Jam Drill**: a customer starts grumbling and a station jams. Run the **Check the counter** tool, then the **Talk to a customer** tool with `customer_id` = `{{office_customer_id}}`. This calms the customer and adds 15 seconds before they leave. Run the **Clear a jammed station** tool with `station` = `{{office_jammed_station}}` to free the station. Every tool call also needs `room` = `{{office_room}}`. |
| 6. Signed Webhooks Boss | Unsubscribe `office.incident` if it's still polling from Mission 4. Set `delivery` to `webhook`, fill **Arguments**, and leave `url` as it is: Postman Desktop provides the callback URL and signing secret. Click **Subscribe**. The server sends a signed challenge and Postman echoes it back. Click **Fire Test Event** to get a signed delivery. Then click **Fire in 10 seconds** and **Disconnect** Postman: the event still reaches the callback, because webhooks don't need a connection. The app's **Webhook log** shows every request the server sent, with its `webhook-id`, `webhook-timestamp`, and `webhook-signature` headers. Choose **Skip Bonus (Graduate)** if you're not on Postman Desktop. |

Each delivered event shows up as an `events / <event name>` row in the Response list. Hover **Subscribed** to reveal **Unsubscribe**.

The checklist advances from real tool and event traffic. Use **Inspect in Wire log** to open the frame behind a hint. **Sandbox** is free play: the same post office and MCP server with no missions, checks, or hints. Trigger any event and call any tool; your quest progress is kept for when you switch back. **Replay Quest** resets the campaign in the current room, including its quest totals, while existing connections stay open.

---

## MCP Events in five minutes

This section applies to any MCP client, not just Postman. The quest walks through each part in order.

**What they are.** MCP Events let a server tell a client that something happened, so the client doesn't have to keep asking. This server implements SEP-3415: it advertises the `io.modelcontextprotocol/events` extension and needs protocol version `2026-07-28`.

**Discovery.** The client calls `events/list`. Each entry describes one event:

| Field | Meaning |
| --- | --- |
| `name` | For example `station.status` |
| `description` | What the event is for |
| `delivery` | The modes it supports: `push`, `poll`, `webhook` |
| `inputSchema` | Subscription arguments. Here they act as a filter (`room`, `subscription_key`) so you only get your own room's events. |
| `payloadSchema` | The shape of each occurrence's `data` |

**An occurrence.** Every event that fires has an `eventId`, `name`, `timestamp`, `data`, and a `cursor`, which marks its place in the event log:

```json
{
  "eventId": "ev-…",
  "name": "station.status",
  "timestamp": "2026-12-09T12:00:00.000Z",
  "data": { "station": "scale", "item": "postcard", "state": "ready" },
  "cursor": "…:42"
}
```

**Three ways to receive events.**

| Mode | Method | How it works | Pick it when |
| --- | --- | --- | --- |
| Push | `events/stream` | The reply is an SSE stream. It opens with `notifications/events/active`, then sends each occurrence as `notifications/events/event`, with `notifications/events/heartbeat` while quiet. The subscription ID is in `_meta`. | You need the lowest delay and can keep a connection open, as in live UIs or agents during a session. |
| Poll | `events/poll` | Ordinary request and response. Send a `cursor` and get back `events`, the next `cursor`, `hasMore`, and `nextPollMs`. `maxEvents` and `maxAgeMs` limit the page. | You want the simplest client, or the client comes and goes, as with scripts and scheduled jobs. |
| Webhook | `events/subscribe` / `events/unsubscribe` | The server sends each occurrence as an HTTP `POST` to `delivery.url`. It first checks the URL with a signed verification challenge that the receiver echoes back. Every delivery is signed with HMAC-SHA256 using the `whsec_` secret (Standard Webhooks headers). Renew the subscription before `refreshBefore`. | Nothing can stay connected, as with backends and serverless functions. |

**Cursors and replay.** A cursor is a bookmark in the event log. Poll from a cursor, or open a stream with one, and the server returns everything after it, so a client that was offline can catch up. Servers keep only recent history. When a cursor is older than that history, the response sets `truncated: true`.

**Events plus tools.** Events are notifications. The client never replies to them. It decides what to do and then makes an ordinary `tools/call`. That loop is what lets an agent react: subscribe to `station.status`, wait for `state: "ready"`, then call `dispatch`.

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
| **`customer.status`** | A visitor arrives (`arrived`), runs low on patience (`grumbling`), or gives up (`left`). | Click **Ring Bell** or **Mail Shuttle**, or open the `customer.status` pill in **On the wire** for one-click **Arrived**, **Grumbling**, and **Left** triggers. |
| **`station.status`** | A station finishes sorting (`ready`) or overheats from sitting too long (`jammed`). | Click any active station directly on the counter to fast-forward its timer, or open the `station.status` pill in **On the wire** for one-click **Ready** and **Jammed** triggers. |
| **`office.incident`** | Something disrupts the shift: `goose`, `rush`, `rain`, `flicker`, `moths`, `fresh_shift`, or `closing`. | Use the **Controls** buttons (**Space Goose**, **Mail Shuttle**, **Meteor Rain**, **Power Flicker**) or open the `office.incident` pill in **On the wire**. |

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
MCP_SERVER_URL=https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai/mcp npm run mcp:host
```

---

## Connect a clerk (MCP clients)

Every room exposes a scoped MCP endpoint (`/r/<room>/mcp`) as well as the root `/mcp` endpoint for MCP Apps hosts. The **Connect** card on the web page shows the root endpoint and the room code to pass to **Start a post office shift**, so your client joins the room you're watching:

- **ChatGPT Work (MCP App + Signed Webhooks):** Connect `https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai/mcp`. Ask ChatGPT to call `open_post_office`, subscribe to `customer.status`, `station.status`, and `office.incident` using the exact `event_filter` returned by the tool, and work the counter with `look`, `process`, `dispatch`, `clear`, and `say`.
- **fast-agent (SEP-3415 Push / Poll):** Connect the room URL `/r/<room>/mcp` with `protocol_mode: modern`, then subscribe to `customer.status`, `station.status`, and `office.incident` via `/events subscribe`. ([fast-agent MCP Events docs](https://fast-agent.ai/mcp/events/))
- **OpenCode (Push Automations):** Run `opencode mcp add postoffice --url <room-mcp-url>` and create a push automation for each of the three events. ([OpenCode MCP docs](https://opencode.ai/docs/mcp-servers/#setup))
- **Python stand-in (`clerk.py`):** Zero-dependency script speaking raw MCP `2026-07-28` over HTTP. Download it from `/clerk.py` or run it from this repo:
  ```sh
  uv run public/clerk.py https://mcp-events-post-office-6d556c9a1a0c0581.agents.public.postman.astropods.ai/r/<room>/mcp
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

On [Astropods](https://docs.astropods.com), `astropods.yml` and `Dockerfile` run the same server on a public, non-frontend port named `mcp`. The server picks up its origin from `ASTRO_EXT_URL_MCP`. Run `ast project start` locally, or `ast deploy` to host it. Point MCP clients at `<public URL>/mcp`; the bare host serves the web page, which SSE clients reject with `Invalid content type, expected "text/event-stream"`. Astropods caps a request at 120 seconds, so `events/stream` push streams drop every two minutes. Clients must reconnect with their last cursor, as `clerk.py` does, or use polling or webhooks instead.

```sh
npm run build        # Typecheck + standalone, single-file MCP App, and MCP Host bundles
npm test             # 49 Vitest unit & protocol tests (push, poll, webhooks, triggers)
npm run test:mcp     # 6 Playwright E2E tests (MCP App sandbox, live wire log, shared rooms)
```
