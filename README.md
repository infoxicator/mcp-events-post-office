# Postman Space Post Office

Run an orbital mail counter powered by MCP Events. Open a shift, bring customers like Cooper to the docking pads, and watch an MCP clerk sort and dispatch their mail for Star Coins. The standalone dashboard and the embedded MCP App share the same live counter.

- **Live app** · [mcp-events-post-office.vercel.app](https://mcp-events-post-office.vercel.app)
- **MCP endpoint** · [https://mcp-events-post-office.vercel.app/mcp](https://mcp-events-post-office.vercel.app/mcp)

![An open three-stream shift with Postmanaut, Cooper and three other customers, active station timers, and earned Star Coins](docs/screenshots/hero-space-post-office.png)

Inspired by the [MCP Events Test Kitchen](https://huggingface.co/spaces/olaservo/mcp-events-test-kitchen).

## How it works

~~~mermaid
flowchart LR
    Clients["MCP hosts and clients<br/>ChatGPT Work · fast-agent · OpenCode<br/>clerk.py · Stand-in"]
    MCP["MCP server<br/>/mcp or /r/:room/mcp"]
    Room["Live room state"]
    Events["MCP Events<br/>postoffice.customer<br/>sorting.timer<br/>street.happening"]
    Dashboard["Standalone dashboard"]
    Widget["Sandboxed MCP App widget"]

    Clients -->|"Streamable HTTP<br/>On wake: look, process, dispatch, clear, say"| MCP
    MCP <-->|"Read and update"| Room
    Room -->|"Publish"| Events
    Events -->|"SSE push · events/stream<br/>Cursor poll · events/poll<br/>HMAC-SHA256 signed webhooks · events/subscribe"| Clients
    MCP -->|"open_post_office<br/>ui://mcp-events-post-office/counter-v1.html"| Widget
    Room <-->|"Live state and controls"| Dashboard
    Room <-->|"Live state and controls"| Widget
~~~

### The clerk’s event loop

Choose **Launch Stand-in** to start a five-minute shift with a built-in clerk listening on three SSE streams. When an event arrives, the clerk calls `look` to read the counter, `process` to start the matching mail item, and `dispatch` when it’s ready. A dispatch earns Star Coins, and `say` can reassure a waiting customer.

The **Zero-G Scale** finishes on a timer and never jams on its own. **Stamper 1**, **Stamper 2**, and the **Rocket Chute** also finish on timers, then jam if ready mail sits for 30 seconds. Use `clear()` to move jammed mail to the **Dead-Letter Airlock Bin**. Three discarded items draw Space Moths.

### Trigger and inspect events

| Event | Try it in the UI |
| --- | --- |
| `postoffice.customer` | On an open shift, use **Ring Bell** to fill a free dock or **Mail Shuttle** to bring up to three customers. The channel’s **Grumbling** and **Left** buttons act on a waiting customer. |
| `sorting.timer` | Click a processing station to finish its timer. Click a ready stamper or chute to force a jam. |
| `street.happening` | Use **Space Goose**, **Mail Shuttle**, **Meteor Rain**, or **Power Flicker** under **Controls**. |

Click any pill in **On the wire** for its description, event kinds, example JSON, live delivery counts and cursor, and one-click triggers. Expand **Wire log** to inspect actual stream requests, event notifications, and tool calls and results.

![The customer event inspector with example JSON and trigger buttons above the live MCP Wire log](docs/screenshots/event-inspector-triggers.png)

## Run locally

Requires **Node.js 22+**.

~~~sh
npm ci
npm run dev
~~~

Open [http://127.0.0.1:5277](http://127.0.0.1:5277). Copy the room link to share a shift.

For production, run `npm run build` then `npm start`. Rooms live in memory and expire. Set `HOST` and `PORT` for the listener. Behind a reverse proxy, forward `X-Forwarded-Proto` and `X-Forwarded-Host` or set `POST_OFFICE_ORIGIN` so tool URLs and the MCP App CSP use the public origin.

## Run the MCP App

~~~sh
npm run demo:mcp
~~~

Open [http://127.0.0.1:5278](http://127.0.0.1:5278). The local host discovers `open_post_office` over Streamable HTTP and renders its UI resource through the MCP Apps AppBridge in a sandbox on port `5279`. Add `?room=orbit-parcel-42` to join a specific room.

![The connected local MCP Host showing the sandboxed Space Post Office widget with Cooper and active shift controls](docs/screenshots/mcp-app-host.png)

Set `PORT` to move all three ports together or set `MCP_HOST_PORT` separately. After building, `MCP_SERVER_URL=https://your-host/mcp npm run mcp:host` connects the host to another server.

## Connect a clerk

Use the **Connect** tabs to copy the endpoint or command for the current room. The Python tab also provides the `clerk.py` download.

- **ChatGPT Work** connects to `/mcp`. Ask it to call `open_post_office` and subscribe to all three events using the exact returned `event_filter`.
- **fast-agent** connects to the room endpoint as `postoffice` with `protocol_mode: modern`. Run `/events subscribe postoffice <event-name>` for each event. [fast-agent MCP Events](https://fast-agent.ai/mcp/events/)
- **OpenCode** connects with `opencode mcp add postoffice --url <room-mcp-url>`. Use `/automation` to create a push automation for each event. [OpenCode MCP documentation](https://opencode.ai/docs/mcp-servers/#setup)
- **Python** runs with `uv run clerk.py <room-mcp-url>` or `python3 clerk.py <room-mcp-url>`. Add `--poll` for cursor polling.

## MCP interface

| Tool | Purpose |
| --- | --- |
| `open_post_office({ room? })` | Opens a room and returns its endpoint, share URL, event names, and filter |
| `look({ room? })` | Starts a clerk shift and returns the counter state |
| `process({ item, room? })` | Starts an item on a free station |
| `dispatch({ customer_id, room? })` | Hands a ready item to a customer and earns star coins |
| `clear({ station, room? })` | Moves a jammed or unwanted item into the dead-letter airlock |
| `say({ text, customer_id?, room? })` | Speaks at the counter and can reassure a waiting customer |

| Event | When it fires |
| --- | --- |
| `postoffice.customer` | A customer arrives, grumbles, or leaves |
| `sorting.timer` | A station finishes sorting or jams |
| `street.happening` | A space interruption occurs or a shift resets or closes |

The MCP Events extension (`io.modelcontextprotocol/events`, protocol `2026-07-28`) advertises channels through `events/list`. Legacy clients such as ChatGPT Work can discover and manage signed webhooks through `initialize`, `events/list`, `events/subscribe`, and `events/unsubscribe`.

Use `/r/:room/mcp` to scope calls to a room. On `/mcp`, pass the room in tool arguments and use the exact `event_filter` returned by `open_post_office` for subscriptions. Modern raw HTTP clients send `Mcp-Method` and `Mcp-Name` on delivery requests. Push consumers can resume from their latest event or heartbeat cursor.

## Verification

~~~sh
npm run build
npm test
npx playwright install chromium
npm run test:mcp
~~~

Playwright starts the built server and sandbox, checks the embedded app across origins, and verifies that standalone visitors share a room.
