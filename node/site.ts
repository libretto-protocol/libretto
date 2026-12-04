/**
 * The site served for working on it: the showcase at `/`, and the library's source, the faces, the examples and the
 * site's own files by their place in this package, a TypeScript file with its types stripped as it is served, or as
 * it is written where `?raw` is asked. It serves no app: the showcase runs its app in the page.
 *
 *     node node/site.ts [port]       on http://127.0.0.1:8788
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';

const PACKAGE = new URL('../', import.meta.url);
const port = Number(process.argv[2] ?? '8788');
const TYPES: { readonly [extension: string]: string } = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', ts: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml' };

createServer((request, response) => {
  void (async () => {
    const [path, query] = (request.url ?? '/').split('?') as [string, string | undefined];
    // The showcase is at its own place, so that what it names beside itself is found there.
    if (path === '/') {
      response.writeHead(302, { location: '/site/showcase.html' });
      return response.end();
    }
    const wanted = path.slice(1);
    // Only these folders, and never a step up.
    const match = /^(src|web|examples|site)\/([a-z0-9-]+\/)*[a-z0-9-]+\.(html|css|ts|json|svg)$/.exec(wanted);
    if (match === null) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      return response.end('Not here.');
    }
    let text: string;
    try {
      text = await readFile(new URL(wanted, PACKAGE), 'utf8');
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain' });
      return response.end('Not here.');
    }
    const extension = match[3] as string;
    const raw = query === 'raw';
    response.writeHead(200, { 'content-type': raw ? 'text/plain; charset=utf-8' : TYPES[extension] ?? 'text/plain', 'cache-control': 'no-cache' });
    response.end(extension === 'ts' && !raw ? stripTypeScriptTypes(text) : text);
  })();
}).listen(port, '127.0.0.1', () => { process.stderr.write(`The site is on http://127.0.0.1:${port}.\n`); });
