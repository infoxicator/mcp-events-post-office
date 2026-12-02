// Adapted from the MCP Apps SDK double iframe host example.
if (window.parent === window) throw new Error('Sandbox requires an MCP host');
const host = new URL(document.referrer);
if (host.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(host.hostname) ||
    Number(host.port) !== Number(location.port) - 1) {
  throw new Error('Unexpected sandbox host');
}

try {
  void window.top!.document;
  throw new Error('The Post Office MCP App requires a separate sandbox origin.');
} catch (error) {
  if (!(error instanceof DOMException)) throw error;
}

const inner = document.createElement('iframe');
inner.title = 'Post Office MCP App';
inner.sandbox.add('allow-scripts', 'allow-same-origin', 'allow-forms');
inner.allow = 'clipboard-write';
document.body.append(inner);

addEventListener('message', event => {
  if (event.source === parent && event.origin === host.origin) {
    if (event.data?.method === 'ui/notifications/sandbox-resource-ready') {
      const html = event.data.params?.html;
      if (typeof html !== 'string') return;
      // The inner about:blank frame inherits the sandbox origin.
      const doc = inner.contentDocument!;
      doc.open();
      doc.write(html);
      doc.close();
    } else {
      inner.contentWindow?.postMessage(event.data, location.origin);
    }
  } else if (event.source === inner.contentWindow && event.origin === location.origin) {
    parent.postMessage(event.data, host.origin);
  }
});
parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} }, host.origin);
