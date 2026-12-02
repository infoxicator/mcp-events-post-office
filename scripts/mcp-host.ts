/** Local AppBridge host and sandbox served on separate loopback origins. */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const appPort = Number(process.env.PORT ?? 5277);
const hostPort = Number(process.env.MCP_HOST_PORT ?? appPort + 1);
const sandboxPort = hostPort + 1;
const endpoint = new URL(process.env.MCP_SERVER_URL || 'http://127.0.0.1:' + appPort + '/mcp');
const hostOrigin = 'http://127.0.0.1:' + hostPort;
const sandboxOrigin = 'http://127.0.0.1:' + sandboxPort;
const buildDirectory = resolve('dist/mcp-host');
const mediaTypes: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
let appServer: ChildProcess | undefined;
let stopping = false;

function serve(sandbox: boolean) {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(req.url ?? '/', sandbox ? sandboxOrigin : hostOrigin);
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204).end();
        return;
      }
      if (!sandbox && url.pathname === '/config') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ endpoint: endpoint.href, sandboxOrigin }));
        return;
      }
      if (sandbox) {
        let csp: { connectDomains?: unknown; resourceDomains?: unknown } | null = null;
        try { csp = JSON.parse(url.searchParams.get('csp') ?? '{}'); } catch { /* Leave external sources blocked. */ }
        const allowConnect = Array.isArray(csp?.connectDomains) && csp.connectDomains.includes(endpoint.origin);
        const allowResources = Array.isArray(csp?.resourceDomains) && csp.resourceDomains.includes(endpoint.origin);
        const resources = allowResources ? ' ' + endpoint.origin : '';
        res.setHeader('Content-Security-Policy', [
          "default-src 'none'", "script-src 'self' 'unsafe-inline'" + resources,
          "style-src 'self' 'unsafe-inline'" + resources, 'font-src data:' + resources,
          'img-src data:' + resources, "connect-src " + (allowConnect ? endpoint.origin : "'none'"),
          "frame-src 'self'", "base-uri 'none'", "object-src 'none'",
        ].join('; '));
        res.setHeader('Referrer-Policy', 'strict-origin');
      }
      const entry = sandbox ? '/mcp-sandbox.html' : '/mcp-host.html';
      const pathname = url.pathname === '/' ? entry : decodeURIComponent(url.pathname);
      if (!pathname.startsWith('/assets/') && pathname !== entry) throw new Error('Invalid asset');
      const path = resolve(buildDirectory, '.' + pathname);
      if (pathname !== entry && !path.startsWith(resolve(buildDirectory, 'assets') + sep)) {
        throw new Error('Invalid asset path');
      }
      const body = await readFile(path);
      res.setHeader('Content-Type', mediaTypes[extname(path)] ?? 'application/octet-stream');
      res.end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}

const host = serve(false);
const sandbox = serve(true);
function shutdown(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  host.close();
  sandbox.close();
  host.closeAllConnections();
  sandbox.closeAllConnections();
  appServer?.kill('SIGTERM');
}
process.once('SIGINT', () => shutdown());
process.once('SIGTERM', () => shutdown());
for (const server of [host, sandbox]) {
  server.on('error', error => { console.error(error.message); shutdown(1); });
}

async function start() {
  if (process.argv.includes('--start-app') && !process.env.MCP_SERVER_URL) {
    const health = new URL('/health', endpoint);
    const probe = () => fetch(health, { signal: AbortSignal.timeout(600) })
      .then(async response => {
        await response.body?.cancel();
        return response.status;
      }).catch(() => 0);
    if (await probe()) {
      throw new Error('Port ' + appPort + ' is occupied. Choose another PORT or run npm run mcp:host.');
    }
    appServer = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--production'], {
      env: { ...process.env, PORT: String(appPort) },
      stdio: 'inherit',
    });
    appServer.once('error', error => { console.error(error.message); shutdown(1); });
    appServer.once('exit', () => { if (!stopping) shutdown(1); });
    for (let attempt = 0; attempt < 50 && !stopping; attempt++) {
      if (await probe() === 200) break;
      if (attempt === 49) throw new Error('The Post Office server did not become ready.');
      await delay(100);
    }
  }
  if (stopping) return;
  sandbox.listen(sandboxPort, '127.0.0.1', () => {
    host.listen(hostPort, '127.0.0.1', () => {
      console.log('MCP host: ' + hostOrigin + '\nMCP endpoint: ' + endpoint.href + '\nSandbox: ' + sandboxOrigin);
    });
  });
}
await start().catch(error => { console.error(error.message); shutdown(1); });
