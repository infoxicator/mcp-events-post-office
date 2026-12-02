# Postman Space Post Office

Run an orbital mail counter with MCP Events. Bring a clerk on duty, ring the bell to call customers to the docking pads, and watch mail sort, dispatch, or jam. Cooper drops by for space mail. The **On the wire** strip shows delivery counts and cursors, and **Wire log** opens the live JSON inspector.

Inspired by the [MCP Events Test Kitchen](https://huggingface.co/spaces/olaservo/mcp-events-test-kitchen).

## Run locally

Requires Node.js 22 or later.

~~~sh
npm install
npm run dev
~~~

Open http://127.0.0.1:5277. Copy the room link to share a shift, or select **Launch Stand-in** for a five-minute shift over real MCP push streams. The **Space Goose**, **Mail Shuttle**, **Meteor Rain**, and **Power Flicker** controls interrupt the counter.

Open any **On the wire** pill to see example payloads and fire a test event. Click a processing or ready station to advance its timer. Customer grumbling and departure tests require a waiting customer.

For production, run `npm run build` then `npm start`. Rooms live in memory and expire. Set `HOST` and `PORT` for the listener. Behind a reverse proxy, forward `X-Forwarded-Proto` and `X-Forwarded-Host` so tool URLs and the MCP App CSP use the public origin. Set `POST_OFFICE_ORIGIN` if every request should advertise a particular origin.

## Run the MCP App

~~~sh
npm run demo:mcp
~~~

Open http://127.0.0.1:5278. The local host discovers `open_post_office` over Streamable HTTP and renders the app through the MCP Apps AppBridge in a sandbox on port 5279. Add `?room=orbit-parcel-42` to open a specific room.

Set `PORT` to move all three ports together or set `MCP_HOST_PORT` separately. After building, `MCP_SERVER_URL=https://your-host/mcp npm run mcp:host` connects the host to another server.

## Connect a clerk

The **Connect** tabs provide the MCP App endpoint, room endpoint, OpenCode command, and Python command. The Python tab also downloads `clerk.py`.

- **MCP App or ChatGPT Work**. Connect to `/mcp`, call `open_post_office`, and subscribe using its returned `event_filter`.
- **fast-agent**. Configure the room endpoint as `postoffice` with `protocol_mode: modern`. Run `/events subscribe postoffice <event-name>` for each event.
- **OpenCode**. Run `opencode mcp add postoffice --url <room-mcp-url>` and create a push automation for each event. [OpenCode MCP documentation](https://opencode.ai/docs/mcp-servers/#setup)
- **Python**. Run `uv run clerk.py <room-mcp-url>` or `python3 clerk.py <room-mcp-url>`. Add `--poll` for cursor polling.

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

The MCP Events extension (`io.modelcontextprotocol/events`, protocol `2026-07-28`) supports cursor polling, SSE push, and signed webhooks. Legacy MCP clients such as ChatGPT Work can discover and manage signed webhooks via `initialize`, `events/list`, `events/subscribe`, and `events/unsubscribe`. Use `/r/:room/mcp` to scope calls to a room. On `/mcp`, pass the room in tool arguments and use the exact returned filter for subscriptions. Modern raw HTTP clients send `Mcp-Method` and `Mcp-Name` on delivery requests. Push consumers can resume from their latest event or heartbeat cursor.

## Verification

~~~sh
npm run build
npm test
npx playwright install chromium
npm run test:mcp
~~~

Playwright starts the built server and sandbox, checks the embedded app across origins, and verifies that standalone visitors share a room.
