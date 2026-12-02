import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { isRoomSlug, mountPostOffice, type PostOfficeView } from './post-office';

const root = document.getElementById('post-office-root')!;
const app = new App({ name: 'Postman Space Post Office', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] });
let view: PostOfficeView | undefined;
let mountedRoom: string | undefined;
let hostContext: McpUiHostContext = {};
let disposed = false;

function showStatus(message: string) {
  const status = document.createElement('div');
  status.className = 'loading-status';
  status.setAttribute('role', 'status');
  status.textContent = message;
  root.replaceChildren(status);
}

function syncDisplay() {
  const fullscreen = hostContext.displayMode === 'fullscreen';
  const nextMode = fullscreen ? 'inline' : 'fullscreen';
  document.body.classList.toggle('is-fullscreen', fullscreen);
  view?.setDisplayMode(Boolean(hostContext.availableDisplayModes?.includes(nextMode)), fullscreen);
}

function applyContext(context: McpUiHostContext) {
  hostContext = { ...hostContext, ...context };
  if (context.theme) applyDocumentTheme(context.theme);
  if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
  if (context.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
  if (context.safeAreaInsets) {
    for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
      document.body.style.setProperty(`--safe-${edge}`, `${context.safeAreaInsets[edge]}px`);
    }
  }
  syncDisplay();
}

function readUrl(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch { /* Tool output may omit an origin. */ }
}

app.ontoolinput = () => {
  if (!view) showStatus('Connecting…');
};
app.ontoolresult = result => {
  if (disposed) return;
  if (result.isError) {
    if (!view) showStatus(result.content.find(part => part.type === 'text')?.text ?? 'The post office could not open.');
    return;
  }
  const metadata = result._meta;
  const output = result.structuredContent as Record<string, unknown> | undefined;
  const addresses = [output?.url, output?.endpoint, metadata?.roomUrl, metadata?.endpoint].map(readUrl);
  const room = [output?.room, metadata?.room, ...addresses.map(url => url?.pathname.match(/^\/r\/([^/]+)(?:\/mcp)?\/?$/)?.[1])]
    .find(isRoomSlug);
  const origin = (readUrl(metadata?.origin) ?? readUrl(output?.origin) ?? addresses.find(Boolean))?.origin;
  if (!isRoomSlug(room) || !origin) {
    if (!view) showStatus('The host did not send a room address.');
    return;
  }
  const roomKey = `${origin}/r/${room}`;
  if (mountedRoom === roomKey) return;
  view?.dispose();
  mountedRoom = roomKey;
  view = mountPostOffice(root, {
    room, origin, embedded: true,
    openLink: async url => {
      const result = await app.openLink({ url });
      if (result.isError) throw new Error('The host could not open the room link.');
    },
    toggleDisplayMode: async () => {
      const mode = hostContext.displayMode === 'fullscreen' ? 'inline' : 'fullscreen';
      const result = await app.requestDisplayMode({ mode });
      applyContext({ displayMode: result.mode });
    },
  });
  syncDisplay();
};
app.onhostcontextchanged = applyContext;
app.onteardown = async () => {
  disposed = true;
  view?.dispose();
  view = undefined;
  return {};
};

void app.connect().then(() => {
  const context = app.getHostContext();
  if (context) applyContext(context);
}).catch(() => {
  if (!disposed && !view) showStatus('This view needs an MCP host to open a room.');
});
