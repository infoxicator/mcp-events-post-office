---
description: "Space Post Office: a playful MCP server showing live MCP events (push, poll, webhook) with an MCP Apps counter widget."
tags: [mcp, events, webhooks, demo, postman]
capabilities:
  - "Serves MCP over Streamable HTTP at /mcp and per-room at /r/<room>/mcp"
  - "Delivers office events by SSE push, cursor polling, or signed webhooks"
  - "Renders a live orbital counter in MCP Apps hosts from the open_post_office tool"
  - "Hosts the Postman Workbench Quest web UI on the same origin"
repository: github:infoxicator/mcp-events-post-office
---

## Overview
An MCP server, not an LLM agent. It hosts a shared, in-memory "post office" room that MCP clients connect to, subscribe to events from, and work through tools (`look`, `process`, `dispatch`, `clear`, `say`). There is no chat or messaging interface.

## Usage
Connect an MCP client (Postman, ChatGPT, Claude) to `<public URL>/mcp`, call `open_post_office`, then subscribe to events with the returned `event_filter`. Open `<public URL>` in a browser for the dashboard and quest.

## Limitations
- Run one replica. Rooms, streams and webhook subscriptions live in process memory and aren't shared across replicas.
- State resets on every restart or redeploy.
- Push streams (`events/stream`) end after 120 seconds, the platform's request limit. Clients reconnect with their last cursor to resume, or use polling or webhooks.
- No authentication. The MCP port is public by design, as on the Vercel deployment.
- Webhook receivers must be public URLs; private and loopback addresses are refused.
