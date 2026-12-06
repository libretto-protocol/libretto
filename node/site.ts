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
import { app as order } from '../examples/shop/server.ts';
import { http, libretto, messages, type HTTPHandler, type HTTPResponse, type Libretto } from './index.ts';
import { httpServerOf } from './http-server.ts';

const PACKAGE = new URL('../', import.meta.url);
const port = Number(process.argv[2] ?? process.env.PORT ?? '8788');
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
  return async (seat, request) => {
    if (request.method === 'GET' && request.path === base + '/activity') {
      return [200, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify(entries)];
    }
    if (request.method === 'GET' && request.path === base + '/client.js') return file('site/' + name + '-presenter.js', false);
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
    return handle(seat, request);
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

const site: HTTPHandler<Seat> = async (_seat, request) => {
  const [path, query] = request.path.split('?');
  if (path === '/') return [302, { location: '/site/index.html' }, ''];
  const wanted = path?.slice(1) ?? '';
  const asset = /^(src|web|react|terminal|examples|site)\/([a-z0-9-]+\/)*[a-z0-9-]+\.(html|css|ts|js|jsx|json|svg)$/;
  const document = /^(bindings\/|examples\/[a-z0-9-]+\/)?[a-zA-Z0-9-]+\.md$/;
  if (asset.test(wanted) || document.test(wanted)) return file(wanted, query === 'raw');
  return undefined;
};

const counter = await libretto<Seat>(counterScenes);
const mail = await libretto<Seat>(mailScenes);
const handlers = [await showcase('counter', counter), await showcase('order', order), await showcase('mail', mail), site];
httpServerOf(() => handlers, request => {
  const door = request.headers?.['showcase-door'];
  return {
    door: door === 'custom-presenter' ? 'Humans · Custom presenter'
      : door === 'presenter' ? 'Humans · Default presenter'
      : door === 'protocol' ? 'Programs · Protocol' : door === 'objects' ? 'Programs · Objects'
      : door === 'tui' ? 'Sys Admins · TUI' : door === 'cli' ? 'Sys Admins · CLI' : 'Messages',
    userName: 'Reader', seat: 'reader',
  };
}).listen(port, '127.0.0.1', () => {
  process.stderr.write(`The site is on http://127.0.0.1:${port}.\n`);
});
