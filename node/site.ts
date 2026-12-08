/**
 * The documentation and the live showcase on one HTTP server. Each demo shares its app and its activity log
 * across clients. TypeScript is stripped for the browser and served verbatim when a reader asks for ?raw.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { stripTypeScriptTypes } from 'node:module';
import { html, htmlPresenter, http, libretto, mcp, messages, rest, type HTTPHandler, type HTTPResponse, type Libretto, type Scene } from './index.ts';
import { typesOf } from './generator.ts';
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

/** The MCP App's page (bindings/mcp.md section 7c): the door's client file, bundled into one HTML document. */
async function mcpPage(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('examples/clients/mcp-app.js', PACKAGE))],
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, minify: true, outdir: 'mcp-app',
  });
  const [script, look] = ['.js', '.css'].map(end => outputFiles.find(each => each.path.endsWith(end))?.text ?? '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto</title>
<style>${look!.replace(/<\/style/gi, '<\\/style')}
body { margin: 0; padding: 0 12px 12px; }</style>
</head>
<body><main></main>
<script type="module">${script!.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>
`;
}
const page = await mcpPage();
type Entry = { door: string; address: string; action: string; taken: boolean; outcome: string };

async function showcase(name: string, folder: string): Promise<HTTPHandler<Seat>> {
  const appFile = fileURLToPath(new URL(`examples/${folder}/app.ts`, PACKAGE));
  const { default: scenes } = await import(pathToFileURL(appFile).href) as { default: Scene<Seat>[] };
  const app = await libretto<Seat>(scenes, { types: typesOf(appFile) });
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
  const tools = observed.handler(mcp<Seat>({ name, version: '0', origins: pageOrigins, page }), http({ path: base + '/mcp' }));
  const pages = observed.handler(html({ presenter: htmlPresenter }), http({ path: base + '/html' }));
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
    const bundled = /\/custom-client\.(js|css)$/.exec(request.path);
    if (request.method === 'GET' && bundled && request.path === base + bundled[0]) {
      const contents = `import {createRoot} from 'react-dom/client'
import {libretto} from '@viliai/libretto'
import Presenter from '../examples/${folder}/presenter.jsx'
const app = await libretto(location.origin + '${base}/messages', {headers: {'showcase-door': 'custom-presenter'}})
createRoot(document.querySelector('main')).render(<Presenter app={app.toObjects()} />)`;
      const result = await build({
        stdin: { contents, loader: 'jsx', resolveDir: fileURLToPath(new URL('site/', PACKAGE)) },
        bundle: true, format: 'esm', jsx: 'automatic', write: false, minify: true, outdir: 'custom',
        define: { 'process.env.NODE_ENV': '"production"' },
      });
      const output = result.outputFiles.find(each => each.path.endsWith('.' + bundled[1]));
      return [200, { 'content-type': TYPES[bundled[1]!]!, 'cache-control': 'no-cache' }, output?.text ?? ''];
    }
    if (request.method === 'GET' && request.path === base + '/custom-presenter') return file('site/react-presenter.html', false);
    if (request.method === 'GET' && request.path === base + '/presenter') return file('site/presenter.html', false);
    return await pages({ ...seat, door: 'Humans · Server-rendered HTML' }, request)
      ?? await resources({ ...seat, door: 'Programs · REST' }, request)
      ?? await tools({ ...seat, door: seat.door === 'Models · MCP App' ? seat.door : 'Models · MCP' }, request)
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

const handlers = [await showcase('counter', 'counter'), await showcase('order', 'shop'), await showcase('mail', 'mail'), site];
const server = httpServerOf(() => handlers, request => {
  const door = request.headers?.['showcase-door'];
  return {
    door: door === 'custom-presenter' ? 'Humans · Custom React app'
      : door === 'presenter' ? 'Humans · Generated web app'
      : door === 'webmcp' ? 'Models · WebMCP' : door === 'mcp-app' ? 'Models · MCP App'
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
