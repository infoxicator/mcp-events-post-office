import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/server';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { EVENTS_EXTENSION, SERVER_INFO, roomSlug } from './events';
import { EVENT_NAMES, type Room } from './office';

export const POST_OFFICE_RESOURCE = 'ui://mcp-events-post-office/counter-v1.html';
export { PROTOCOL_VERSION } from './events';

export interface OfficeGateway {
  origin: string;
  scopedRoom?: string;
  room: (slug?: string) => Room;
  openRoom: (slug?: string) => Room;
  subscriptionKey: (slug: string) => string;
  html?: () => Promise<string>;
  isStandIn?: boolean;
}

const roomSchema = roomSlug.optional();
const resourceHtml = () => readFile(resolve('dist/mcp/mcp-app.html'), 'utf8');

export function createOfficeMcp(gateway: OfficeGateway) {
  const { origin, scopedRoom } = gateway;
  const server = new McpServer(SERVER_INFO, {
    instructions: 'You are the postal clerk at Postman Space Post Office. Call open_post_office to get a room and subscribe to postoffice.customer, sorting.timer, and street.happening using its exact event_filter. Inspect with look; process each customer order at the matching station; dispatch as soon as ready; clear jammed stations; use say to reassure customers. Watch push events and respond quickly. The Zero-G Scale never jams. The Stampers and Rocket Chute can jam if a ready item sits too long.',
  });
  server.server.registerCapabilities({ events: {}, extensions: { [EVENTS_EXTENSION]: {} } } as never);
  const roomFor = (slug?: string) => gateway.room(scopedRoom ?? slug);
  const success = (value: unknown, message?: string) => ({
    isError: false,
    content: [{ type: 'text' as const, text: message ?? JSON.stringify(value) }],
    structuredContent: value as Record<string, unknown>,
  });
  const failure = (error: unknown) => ({
    isError: true,
    content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
  });
  const tool = (name: string, slug: string | undefined, args: Record<string, unknown>, run: (room: Room) => unknown, message?: string) => {
    try {
      const room = roomFor(slug);
      room.wire({ direction: 'in', method: 'tools/call', summary: name, payload: { name, arguments: args } });
      const quest = gateway.isStandIn ? undefined : room.quest;
      const before = quest && name === 'clear' ? room.stationStatus(args.station) : undefined;
      try {
        const value = run(room);
        const result = success(value, message);
        const wire = room.wire({
          direction: 'out', method: 'tools/call result', summary: name,
          payload: { name, text: name === 'look' ? '(the state of the post office)' : result.content[0].text },
        });
        quest?.onToolResult(name, args, { value, before, timerPosition: room.deliveryCursor('sorting.timer') }, wire);
        return result;
      } catch (error) {
        const result = failure(error);
        const wire = room.wire({
          direction: 'out', method: 'tools/call result', summary: `${name} · error`,
          payload: { name, text: result.content[0].text, isError: true },
        });
        quest?.onToolResult(name, args, { error: result.content[0].text }, wire);
        return result;
      }
    } catch (error) {
      return failure(error);
    }
  };

  registerAppTool(server, 'open_post_office', {
    title: 'Open Postman Space Post Office',
    description: 'Open a new orbital post office room or return the named room. Subscribe to its customer, timer, and street events, then work the counter with look, process, dispatch, clear, and say.',
    inputSchema: z.object({ room: roomSchema }),
    _meta: { ui: { resourceUri: POST_OFFICE_RESOURCE }, 'openai/outputTemplate': POST_OFFICE_RESOURCE },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ room: requested }) => {
    try {
      const room = gateway.openRoom(scopedRoom ?? requested);
      const name = 'open_post_office';
      room.wire({ direction: 'in', method: 'tools/call', summary: name, payload: { name, arguments: { room: requested } } });
      const endpoint = `${origin}/r/${room.slug}/mcp`;
      const url = `${origin}/r/${room.slug}`;
      const event_filter = { room: room.slug, subscription_key: gateway.subscriptionKey(room.slug) };
      const connection = scopedRoom
        ? `This request is scoped to ${endpoint}.`
        : `For the Quest, keep the root /mcp request open and select "Pin app so new events don't replace it" in Response → Preview. Room-scoped endpoint is ${endpoint}.`;
      const text = `Post office ${room.slug} is ready. ${connection} Call look to begin the shift and use event_filter to subscribe to postoffice.customer, sorting.timer, and street.happening. ${url}`;
      const wire = room.wire({ direction: 'out', method: 'tools/call result', summary: name, payload: { name, text } });
      if (!gateway.isStandIn) room.quest?.onOpenPostOffice(wire);
      return {
        isError: false,
        content: [{ type: 'text', text }],
        structuredContent: { room: room.slug, endpoint, url, events: [...EVENT_NAMES], event_filter, open: room.open },
        _meta: { origin, room: room.slug, endpoint, roomUrl: url },
      };
    } catch (error) { return failure(error); }
  });

  server.registerTool('look', {
    title: 'Look around the post office',
    description: 'Read customers, station timers, score, dead-letter pile, menu, and recently spoken lines. Also starts your clerk shift.',
    inputSchema: z.object({ room: roomSchema }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ room }) => tool('look', room, {}, state => ({
    ...state.look(),
    endpoint: `${origin}/r/${state.slug}/mcp`,
    event_filter: { room: state.slug, subscription_key: gateway.subscriptionKey(state.slug) },
  })));

  server.registerTool('process', {
    title: 'Process a mail item',
    description: 'Put an ordered item on an available Zero-G Scale, Stamper, or Rocket Chute. Use an item id from the menu.',
    inputSchema: z.object({ item: z.string().min(1), room: roomSchema }),
  }, async ({ item, room }) => tool('process', room, { item }, state => state.process(item), `Started processing ${item}.`));

  server.registerTool('dispatch', {
    title: 'Dispatch a ready item',
    description: 'Hand a ready item to the waiting customer who ordered it and earn star coins.',
    inputSchema: z.object({ customer_id: z.string().min(1), room: roomSchema }),
  }, async ({ customer_id, room }) => tool('dispatch', room, { customer_id }, state => state.dispatch(customer_id), `Dispatched order for ${customer_id}.`));

  server.registerTool('clear', {
    title: 'Clear a sorting station',
    description: 'Move a jammed or unwanted item off a station into the dead-letter pile.',
    inputSchema: z.object({ station: z.string().min(1), room: roomSchema }),
  }, async ({ station, room }) => tool('clear', room, { station }, state => state.clear(station), `Cleared ${station}.`));

  server.registerTool('say', {
    title: 'Speak at the counter',
    description: 'Say a short line aloud to coordinate clerks and soothe a waiting customer.',
  inputSchema: z.object({ text: z.string().max(300), customer_id: z.string().nullable().optional(), room: roomSchema }),
  }, async ({ text, customer_id, room }) => tool('say', room, { text, customer_id }, state => state.say(text, customer_id), text));

  const resourceMeta = {
    ui: { prefersBorder: false, csp: { connectDomains: [origin], resourceDomains: [origin] } },
    'openai/widgetCSP': { connect_domains: [origin], resource_domains: [origin], redirect_domains: [origin] },
  };
  registerAppResource(server, 'Postman Space Post Office counter', POST_OFFICE_RESOURCE, { mimeType: RESOURCE_MIME_TYPE, _meta: resourceMeta }, async () => {
    const text = (await (gateway.html?.() ?? resourceHtml())).replace(/(src|href)="\.\/assets\//g, `$1="${origin}/mcp/assets/`);
    return { contents: [{
      uri: POST_OFFICE_RESOURCE,
      mimeType: RESOURCE_MIME_TYPE,
      text,
      _meta: resourceMeta,
    }] };
  });

  return server;
}
