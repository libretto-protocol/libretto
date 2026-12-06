/**
 * The documentation and the live showcase on one HTTP server. Each demo shares its app and its activity log
 * across clients. TypeScript is stripped for the browser and served verbatim when a reader asks for ?raw.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { stripTypeScriptTypes } from 'node:module';
import mailScenes from '../examples/mail/app.js';
import counterScenes from '../examples/counter/app.ts';
import shopScenes from '../examples/shop/app.js';
import { html, http, libretto, mcp, messages, rest, type HTTPHandler, type HTTPResponse, type Libretto } from './index.ts';
import { httpServerOf } from './http-server.ts';
import { localInspector } from './inspector.ts';

const PACKAGE = new URL('../', import.meta.url);
const port = Number(process.argv[2] ?? process.env.PORT ?? '8788');
const loopbackOrigins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
const inspector = localInspector();
const pageOrigins = [...loopbackOrigins];
const configuredOrigin = process.env.SHOWCASE_ORIGIN ? new URL(process.env.SHOWCASE_ORIGIN).origin : undefined;
if (configuredOrigin) pageOrigins.push(configuredOrigin);
const localPreview = !configuredOrigin || loopbackOrigins.includes(configuredOrigin);
const TYPES: Record<string, string> = { md: 'text/plain; charset=utf-8', html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', ts: 'text/javascript; charset=utf-8', js: 'text/javascript; charset=utf-8', jsx: 'text/plain; charset=utf-8', json: 'application/json', svg: 'image/svg+xml' };
type Seat = { door: string; userName: string; seat: string };
type Entry = { door: string; address: string; action: string; taken: boolean; outcome: string };

async function showcase(name: string, app: Libretto<Seat>): Promise<HTTPHandler<Seat>> {
  const base = `/showcase/${name}`;
  const entries: Entry[] = [];
  const observed = await libretto<Seat>({
    ...app,
    async act(seat, request) {
      const answer = await app.act(seat, request);
      entries.unshift({
        door: seat.door, address: request.address, action: request.path.join('.'),
        taken: answer.taken, outcome: answer.taken ? 'Taken' : answer.sentence,
      });
      if (entries.length > 100) entries.pop();
      return answer;
    },
  });
  const handle = observed.handler(messages(), http({ path: base + '/messages' }));
  const resources = observed.handler(rest({ swagger: true, info: {
    title: { counter: 'Counter', order: 'Simple Shop', mail: 'Email Client' }[name] ?? name,
  } }), http({ path: base + '/rest' }));
  const tools = observed.handler(mcp<Seat>({ name, version: '0', origins: pageOrigins }), http({ path: base + '/mcp' }));
  const pages = observed.handler(html(), http({ path: base + '/html' }));
  return async (seat, request) => {
    if (request.path === base + '/inspector') {
      const { host, referer } = request.headers ?? {};
      const localOrigin = 'http://' + host;
      const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
      if (request.method !== 'GET') return [405, { ...headers, allow: 'GET' }, ''];
      if (!localPreview || !loopbackOrigins.includes(localOrigin) || referer !== localOrigin + '/'
        || request.headers?.['sec-fetch-site'] !== 'same-origin'
        || request.headers?.['sec-fetch-mode'] !== 'navigate'
        || request.headers?.['sec-fetch-user'] !== '?1') {
        return [403, headers, 'Open MCP Inspector from the local showcase.'];
      }
      try {
        const location = await inspector.urlFor(loopbackOrigins[0]! + base + '/mcp');
        return [303, { ...headers, location }, ''];
      } catch (error) {
        process.stderr.write(String(error) + '\n');
        return [503, headers, 'MCP Inspector could not start. Run the terminal command shown in the showcase.'];
      }
    }
    if (request.method === 'GET' && request.path === base + '/activity') {
      return [200, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify(entries)];
    }
    if (request.method === 'GET' && request.path === base + '/client.js') return file('site/presenter-client.js', false);
    if (request.method === 'GET' && request.path === base + '/custom-client.js') {
      const result = await build({
        entryPoints: [fileURLToPath(new URL('site/' + name + '-custom.jsx', PACKAGE))],
        bundle: true, format: 'esm', jsx: 'automatic', write: false, minify: true,
        define: { 'process.env.NODE_ENV': '"production"' },
      });
      return [200, { 'content-type': TYPES.js!, 'cache-control': 'no-cache' }, result.outputFiles[0]!.text];
    }
    if (request.method === 'GET' && request.path === base + '/custom-presenter') return file('site/react-presenter.html', false);
    if (request.method === 'GET' && request.path === base + '/presenter') return file('site/presenter.html', false);
    return await pages({ ...seat, door: 'Humans · Server-rendered HTML' }, request)
      ?? await resources({ ...seat, door: 'Programs · REST' }, request)
      ?? await tools({ ...seat, door: 'Models · MCP' }, request)
      ?? handle(seat, request);
  };
}

async function file(wanted: string, raw: boolean): Promise<HTTPResponse | undefined> {
  let text: string;
  try {
    text = await readFile(new URL(wanted, PACKAGE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const extension = wanted.slice(wanted.lastIndexOf('.') + 1);
  return [200, { 'content-type': raw ? 'text/plain; charset=utf-8' : TYPES[extension] ?? 'text/plain', 'cache-control': 'no-cache' },
    extension === 'ts' && !raw ? stripTypeScriptTypes(text) : text];
}

let replPage: Promise<string> | undefined;
async function programRepl(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('site/program-repl.ts', PACKAGE))],
    bundle: true, write: false,
  });
  const source = JSON.stringify(outputFiles[0]!.text).replace(/</g, '\\u003c');
  return `<!doctype html><title>Libretto program shell</title><script>
    addEventListener('message', event => {
      if (event.source !== parent || event.ports.length !== 1) return;
      const url = URL.createObjectURL(new Blob([${source}], {type: 'text/javascript'}));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.postMessage(event.data, event.ports);
    }, {once: true});
  </script>`;
}

const site: HTTPHandler<Seat> = async (_seat, request) => {
  const [path, query] = request.path.split('?');
  if (path === '/showcase/program-repl' && request.method === 'GET') {
    return [200, {
      'content-type': TYPES.html!,
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; sandbox allow-scripts",
    }, await (replPage ??= programRepl())];
  }
  if (path === '/') return [302, { location: '/site/index.html' }, ''];
  const wanted = path?.slice(1) ?? '';
  const asset = /^(src|web|react|terminal|examples|site)\/([a-z0-9-]+\/)*[a-z0-9-]+\.(html|css|ts|js|jsx|json|svg)$/;
  const document = /^(bindings\/|examples\/[a-z0-9-]+\/)?[a-zA-Z0-9-]+\.md$/;
  if (asset.test(wanted) || document.test(wanted)) return file(wanted, query === 'raw');
  return undefined;
};

const counter = await libretto<Seat>(counterScenes);
const mail = await libretto<Seat>(mailScenes);
const order = await libretto<Seat>(shopScenes);
const handlers = [await showcase('counter', counter), await showcase('order', order), await showcase('mail', mail), site];
const server = httpServerOf(() => handlers, request => {
  const door = request.headers?.['showcase-door'];
  return {
    door: door === 'custom-presenter' ? 'Humans · Custom React app'
      : door === 'presenter' ? 'Humans · Generated web app'
      : door === 'webmcp' ? 'Models · WebMCP'
      : door === 'protocol' ? 'Programs · Protocol' : door === 'objects' ? 'Programs · Objects'
      : door === 'tui' ? 'SysAdmins · TUI' : door === 'cli' ? 'SysAdmins · CLI' : 'Messages',
    userName: 'Reader', seat: 'reader',
  };
}).listen(port, '127.0.0.1', () => {
  process.stderr.write(`The site is on http://127.0.0.1:${port}.\n`);
});

function stop(): void {
  inspector.close();
  server.close();
  server.closeAllConnections();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
