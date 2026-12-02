import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AppBridge, PostMessageTransport, getToolUiResourceUri, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/app-bridge';

const status = document.getElementById('host-status')!;
const diagnostic = document.getElementById('diagnostic')!;
const frame = document.getElementById('app-frame') as HTMLIFrameElement;
const closeButton = document.getElementById('host-close') as HTMLButtonElement;
const client = new Client({ name: 'Post Office local MCP host', version: '1.0.0' });
let bridge: AppBridge | undefined;

function waitForSandbox(origin: string) {
  return new Promise<void>((resolve, reject) => {
    const listener = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin ||
          event.data?.method !== 'ui/notifications/sandbox-proxy-ready') return;
      clearTimeout(timeout);
      removeEventListener('message', listener);
      resolve();
    };
    const timeout = setTimeout(() => {
      removeEventListener('message', listener);
      reject(new Error('The sandbox did not start.'));
    }, 8000);
    addEventListener('message', listener);
  });
}

async function disconnect() {
  await Promise.allSettled([bridge?.close(), client.close()]);
  frame.hidden = true;
  frame.removeAttribute('src');
}

try {
  const configResponse = await fetch('/config');
  if (!configResponse.ok) throw new Error('The host configuration is unavailable.');
  const config = await configResponse.json() as { endpoint: string; sandboxOrigin: string };
  const endpoint = new URL(config.endpoint);
  await client.connect(new StreamableHTTPClientTransport(endpoint));

  const { tools } = await client.listTools();
  const openTool = tools.find(tool => tool.name === 'open_post_office');
  const uri = openTool && getToolUiResourceUri(openTool);
  if (!uri) throw new Error('open_post_office did not advertise an MCP App resource.');
  const { contents } = await client.readResource({ uri });
  const resource = contents[0];
  if (!resource || resource.mimeType !== RESOURCE_MIME_TYPE || !('text' in resource)) {
    throw new Error('Expected an MCP App HTML resource.');
  }

  const ui = resource._meta?.ui as { csp?: Record<string, unknown> } | undefined;
  const sandboxUrl = new URL('/mcp-sandbox.html', config.sandboxOrigin);
  sandboxUrl.searchParams.set('csp', JSON.stringify(ui?.csp ?? {}));
  const ready = waitForSandbox(sandboxUrl.origin);
  frame.src = sandboxUrl.href;
  frame.hidden = false;
  await ready;

  bridge = new AppBridge(client, { name: 'Post Office local MCP host', version: '1.0.0' }, {
    openLinks: {},
    serverTools: client.getServerCapabilities()?.tools,
    serverResources: client.getServerCapabilities()?.resources,
  }, { hostContext: {
    theme: 'dark',
    platform: 'web',
    displayMode: 'inline',
    availableDisplayModes: ['inline', 'fullscreen'],
    containerDimensions: { width: innerWidth, height: innerHeight },
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
  } });
  bridge.onopenlink = async ({ url }) => {
    const target = new URL(url);
    if (target.origin !== endpoint.origin) return { isError: true };
    window.open(target.href, '_blank', 'noopener,noreferrer');
    return {};
  };
  bridge.onrequestdisplaymode = async ({ mode }) => {
    const display = mode === 'fullscreen' ? 'fullscreen' : 'inline';
    document.body.classList.toggle('fullscreen', display === 'fullscreen');
    bridge!.sendHostContextChange({ displayMode: display });
    return { mode: display };
  };
  bridge.onerror = error => {
    status.textContent = 'App connection error';
    status.dataset.connected = 'false';
    diagnostic.textContent = String(error);
    diagnostic.hidden = false;
  };

  let markInitialized!: () => void;
  const initialized = new Promise<void>(resolve => { markInitialized = resolve; });
  bridge.oninitialized = markInitialized;
  await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
  let initTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await bridge.sendSandboxResourceReady({ html: resource.text, csp: ui?.csp });
    await Promise.race([
      initialized,
      new Promise<never>((_, reject) => {
        initTimeout = setTimeout(() => reject(new Error('The MCP App did not initialize.')), 8000);
      }),
    ]);
  } finally {
    clearTimeout(initTimeout);
  }
  const room = new URLSearchParams(location.search).get('room');
  const args = room ? { room } : {};
  bridge.sendToolInput({ arguments: args });
  const result = await client.callTool({ name: 'open_post_office', arguments: args });
  if (result.isError) throw new Error(JSON.stringify(result.content));
  await bridge.sendToolResult(result);

  status.textContent = 'Connected';
  status.dataset.connected = 'true';
  diagnostic.hidden = true;
  closeButton.disabled = false;
  closeButton.onclick = async () => {
    closeButton.disabled = true;
    try {
      await bridge?.teardownResource({});
    } finally {
      await disconnect();
      document.body.classList.remove('fullscreen');
      status.textContent = 'App closed';
      status.dataset.connected = 'false';
    }
  };
  addEventListener('pagehide', () => { void disconnect(); }, { once: true });
} catch (error) {
  await disconnect();
  status.textContent = 'Connection failed';
  diagnostic.textContent = error instanceof Error ? error.message : String(error);
}
