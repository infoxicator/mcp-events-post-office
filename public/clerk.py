#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Work a Postman Space Post Office shift using only the MCP endpoint and Python's stdlib."""

import argparse
from collections import Counter
from http.client import HTTPException
import itertools
import json
import queue
import threading
import time
import urllib.request
import uuid
from urllib.error import HTTPError

PROTOCOL = "2026-07-28"
EVENTS = ("postoffice.customer", "sorting.timer", "street.happening")


def sse_messages(response):
    """Read JSON messages from SSE, including multi-line data frames."""
    lines = []
    for raw in response:
        line = raw.decode("utf-8").rstrip("\r\n")
        if not line:
            if lines:
                yield json.loads("\n".join(lines))
                lines.clear()
        elif line.startswith("data:"):
            lines.append(line[5:].lstrip(" "))


class Office:
    def __init__(self, endpoint, token):
        self.endpoint = endpoint
        self.token = token
        self.ids = itertools.count(1)
        self.clerk_id = str(uuid.uuid4())
        self.greeted = set()

    def send(self, method, params=None, *, stream=False):
        params = dict(params or {})
        request_id = next(self.ids)
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Mcp-Method": method,
            "MCP-Protocol-Version": PROTOCOL,
            "X-Post-Office-Clerk": self.clerk_id,
        }
        params["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": PROTOCOL,
            "io.modelcontextprotocol/clientInfo": {"name": "Post Office Python clerk", "version": "1.0.0"},
            "io.modelcontextprotocol/clientCapabilities": {
                "extensions": {"io.modelcontextprotocol/events": {}}
            },
        }
        if "name" in params:
            headers["Mcp-Name"] = params["name"]
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        body = {"jsonrpc": "2.0", "id": request_id, "method": method, "params": params}
        request = urllib.request.Request(self.endpoint, json.dumps(body).encode(), headers, method="POST")
        try:
            return request_id, urllib.request.urlopen(request, timeout=35 if stream else 10)
        except HTTPError as error:
            with error:
                message = error.read(8192).decode("utf-8", "replace")
            raise RuntimeError(f"HTTP {error.code} for {method}: {message}") from error

    def rpc(self, method, params=None):
        request_id, response = self.send(method, params)
        with response:
            if response.headers.get_content_type() == "text/event-stream":
                reply = next((msg for msg in sse_messages(response) if msg.get("id") == request_id), {})
            else:
                reply = json.load(response)
        if "error" in reply:
            raise RuntimeError(reply["error"].get("message", str(reply["error"])))
        if "result" not in reply:
            raise RuntimeError(f"No JSON-RPC result for {method}")
        return reply["result"]

    def tool(self, name, **arguments):
        reply = self.rpc("tools/call", {"name": name, "arguments": arguments})
        if reply.get("isError"):
            raise RuntimeError(" ".join(part.get("text", "") for part in reply.get("content", [])))
        return reply.get("structuredContent") or {}

    def shift(self):
        state = self.tool("look")
        if not state["open"]:
            return
        customers = list(state["customers"])
        stations = state["stations"]
        for station in sorted(stations, key=lambda station: not station.get("customerId")):
            status = station["status"]
            if status == "ready":
                reservation = station.get("customerId")
                matching = next((customer for customer in customers
                                 if customer["item"] == station["item"]
                                 and (reservation is None or customer["id"] == reservation)), None)
                if matching:
                    self.tool("dispatch", customer_id=matching["id"])
                    customers.remove(matching)
                    for other in stations:
                        if other.get("customerId") == matching["id"]:
                            other["customerId"] = None
                else:
                    self.tool("clear", station=station["id"])
                station["status"] = "idle"
            elif status == "jammed":
                self.tool("clear", station=station["id"])
                station["status"] = "idle"

        processing = [station for station in stations if station["status"] == "processing"]
        reserved = {station["customerId"] for station in processing if station.get("customerId")}
        spare = Counter(station["item"] for station in processing if not station.get("customerId"))
        available = Counter(station["kind"] for station in stations if station["status"] == "idle")
        menu = {item["id"]: item for item in state["menu"]}
        self.greeted.intersection_update(customer["id"] for customer in customers)
        for customer in customers:
            if customer["id"] not in self.greeted:
                self.tool("say", text=f"Welcome to the counter, {customer['name']}.")
                self.greeted.add(customer["id"])
            item = customer["item"]
            kind = menu[item]["station"]
            if customer["id"] not in reserved:
                if spare[item]:
                    spare[item] -= 1
                elif available[kind]:
                    self.tool("process", item=item)
                    available[kind] -= 1
            if customer["mood"] == "grumbling":
                self.tool("say", text="Thank you for waiting. It’s on the sorting bench.", customer_id=customer["id"])

    def watch(self, name, mode, wake, stop):
        cursor = None
        retry = 1.0
        while not stop.is_set():
            params = {"name": name, "arguments": {}, "cursor": cursor}
            try:
                if mode == "poll":
                    result = self.rpc("events/poll", params)
                    cursor = result.get("cursor", cursor)
                    if result.get("events") or result.get("truncated"):
                        wake()
                    interval = result.get("nextPollMs", 1000)
                    if not result.get("hasMore"):
                        stop.wait(max(0.1, interval / 1000))
                else:
                    _, response = self.send("events/stream", {**params, "heartbeatMs": 10000}, stream=True)
                    with response:
                        if response.headers.get_content_type() != "text/event-stream":
                            error = json.load(response).get("error", {})
                            raise RuntimeError(error.get("message", "The server did not open an SSE stream"))
                        for message in sse_messages(response):
                            if stop.is_set():
                                return
                            if "error" in message:
                                raise RuntimeError(message["error"]["message"])
                            retry = 1.0
                            data = message.get("params", {})
                            cursor = data.get("cursor", cursor)
                            if message.get("method") in ("notifications/events/active", "notifications/events/event"):
                                wake()
                    if stop.wait(1):
                        return
                retry = 1.0
            except (HTTPException, OSError, RuntimeError, ValueError) as error:
                print(f"{name}: {error}. Reconnecting in {retry:g}s.", flush=True)
                stop.wait(retry)
                retry = min(retry * 2, 20)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("endpoint", help="Room MCP URL, for example http://127.0.0.1:5277/r/orbit-parcel-42/mcp")
    parser.add_argument("--poll", action="store_true", help="Use cursor polling instead of SSE push")
    parser.add_argument("--token-env", metavar="VARIABLE", help="Read an optional bearer token from this environment variable")
    args = parser.parse_args()
    token = None
    if args.token_env:
        import os
        token = os.environ.get(args.token_env)
        if not token:
            parser.error(f"{args.token_env} is not set")
    office = Office(args.endpoint, token)
    try:
        discovery = office.rpc("server/discover")
        if PROTOCOL not in discovery.get("supportedVersions", []):
            parser.error(f"The endpoint did not advertise {PROTOCOL}")
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, f"Could not discover this MCP endpoint: {error}\n")

    delivery = "poll" if args.poll else "push"
    stop = threading.Event()
    work = queue.Queue(maxsize=1)

    def wake():
        try:
            work.put_nowait(True)
        except queue.Full:
            pass

    for name in EVENTS:
        threading.Thread(target=office.watch, args=(name, delivery, wake, stop), daemon=True).start()
    print(f"On duty via {delivery}. Ring the counter bell to bring a customer. Ctrl+C ends the shift.", flush=True)
    wake()
    try:
        while True:
            try:
                work.get(timeout=10)
            except queue.Empty:
                # A look renews the short clerk lease for polling clients and recovers
                # from a dropped stream while its cursor is reconnecting.
                pass
            try:
                office.shift()
            except (OSError, RuntimeError, ValueError) as error:
                print(f"Couldn't finish a counter action: {error}", flush=True)
    except KeyboardInterrupt:
        print("\nThe clerk has stepped away.", flush=True)
    finally:
        stop.set()


if __name__ == "__main__":
    main()
