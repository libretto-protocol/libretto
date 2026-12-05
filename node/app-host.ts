/**
 * A host for trying the face as a page drawn in a conversation (bindings/mcp.md section 7c) without a chat app: it
 * starts a server of the Model Context Protocol as a program, plays the model's part by calling `show`, and draws the
 * page the server gives for it in a sandboxed frame, passing its messages on as a host of MCP Apps does. It is for
 * working on the library, not a host anyone runs: a real one keeps the page on an origin of its own, behind a proxy.
 *
 *     node node/app-host.ts "node examples/shop/stdio.ts" [port]      on http://127.0.0.1:8790
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { startProgram } from './stdio.ts';
import type { Json, JsonGroup } from '../src/types.ts';

const command = process.argv[2];
if (command === undefined) {
  process.stderr.write('Say which server to start: node node/app-host.ts "node examples/shop/stdio.ts" [port]\n');
  process.exit(2);
}
const port = Number(process.argv[3] ?? '8790');

const program = startProgram(command);
const waiting = new Map<number, (message: JsonGroup) => void>();
let sent = 0;
program.listen(message => {
  const take = typeof message.id === 'number' && message.method === undefined ? waiting.get(message.id) : undefined;
  if (take !== undefined) {
    waiting.delete(message.id as number);
    take(message);
  } else if (message.method !== undefined && message.id !== undefined) {
    // A request of the server's, such as a question for the person: this host asks nothing.
    program.send({ jsonrpc: '2.0', id: message.id as Json, error: { code: -32601, message: 'This host takes no requests.' } });
  }
}, () => { process.stderr.write('The server went away.\n'); process.exit(1); });
const request = (method: string, params: JsonGroup): Promise<JsonGroup> => new Promise(resolve => {
  const id = ++sent;
  waiting.set(id, resolve);
  program.send({ jsonrpc: '2.0', id, method, params });
});

// The handshake, saying that this client draws pages (MCP Apps).
const begun = await request('initialize', {
  protocolVersion: '2025-11-25',
  capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } },
  clientInfo: { name: 'libretto-app-host', version: '0.1.0' },
});
if (begun.error !== undefined) {
  process.stderr.write(`The server refused to begin: ${JSON.stringify(begun.error)}\n`);
  process.exit(1);
}
program.send({ jsonrpc: '2.0', method: 'notifications/initialized' });

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>App host</title>
<style>
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #f2f2ef; color: #1d1d1b; }
main { max-width: 880px; margin: 0 auto; padding: 24px 16px; }
form { display: flex; gap: 8px; margin-bottom: 16px; }
input { flex: 1; font: inherit; padding: 6px 10px; }
iframe { width: 100%; border: 1px solid #d6d5d0; border-radius: 10px; background: #fff; height: 200px; }
pre { font-size: 12px; background: #fff; border: 1px solid #d6d5d0; padding: 8px; max-height: 240px; overflow: auto; white-space: pre-wrap; }
</style>
</head>
<body><main>
<p>A host for trying the face as an MCP App. The model's part is played by the button: it calls <code>show</code>.</p>
<form id="ask"><input id="address" value="/orders/42" aria-label="Address"><button>Show</button></form>
<div id="frames"></div>
<h2>Messages between the page and this host</h2>
<pre id="log"></pre>
</main>
<script type="module">
const log = text => { const pre = document.getElementById('log'); pre.textContent += text + '\\n'; pre.scrollTop = pre.scrollHeight; };
const rpc = async (method, params) => (await fetch('/rpc', { method: 'POST', body: JSON.stringify({ method, params }) })).json();
const tools = (await rpc('tools/list', {})).result.tools;
const show = tools.find(tool => tool.name === 'show');
if (show === undefined) log('The server has no tool "show": it was not given a face.');

import { hostCall } from '/app-bridge.js';
document.getElementById('ask').addEventListener('submit', async event => {
  event.preventDefault();
  const address = document.getElementById('address').value;
  const called = await rpc('tools/call', { name: 'show', arguments: { address } });
  log('model ← show: ' + JSON.stringify(called.result).slice(0, 200));
  const uri = show._meta.ui.resourceUri;
  const page = (await rpc('resources/read', { uri })).result.contents[0];
  log('host: read ' + uri + ' as ' + page.mimeType + ', ' + page.text.length + ' characters');
  const frame = document.createElement('iframe');
  document.getElementById('frames').prepend(frame);
  hostCall(frame, {
    html: page.text,
    input: { address },
    result: called.result,
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    pass: (method, params) => rpc(method, params),
    heard: (method, params) => log('page → ' + (method ?? 'answer') + ' ' + JSON.stringify(params ?? {}).slice(0, 160)),
  });
});
</script>
</body>
</html>
`;

createServer((incoming, response) => {
  void (async () => {
    if (incoming.method === 'GET' && incoming.url === '/app-bridge.js') {
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      return response.end(stripTypeScriptTypes(await readFile(new URL('../web/app-bridge.ts', import.meta.url), 'utf8')));
    }
    if (incoming.method === 'GET' && incoming.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return response.end(PAGE);
    }
    if (incoming.method === 'POST' && incoming.url === '/rpc') {
      let text = '';
      for await (const chunk of incoming) text += String(chunk);
      const asked = JSON.parse(text) as { method: string; params: JsonGroup };
      const answer = await request(asked.method, asked.params);
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify(answer));
    }
    response.writeHead(404);
    response.end();
  })();
}).listen(port, '127.0.0.1', () => { process.stderr.write(`The host is on http://127.0.0.1:${port}.\n`); });
