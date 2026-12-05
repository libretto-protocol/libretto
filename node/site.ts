/**
 * The site served for working on it: the explainer at `/`, the showcase beside it, and the library's source, the faces, the examples and the
 * site's own files by their place in this package, a TypeScript file with its types stripped as it is served, or as
 * it is written where `?raw` is asked. It serves no app: the showcase runs its app in the page.
 *
 *     node node/site.ts [port]       on http://127.0.0.1:8788
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { faceApp } from './face-app.ts';

let faceAppPage: Promise<string> | undefined;

const PACKAGE = new URL('../', import.meta.url);
const port = Number(process.argv[2] ?? '8788');
const TYPES: { readonly [extension: string]: string } = { md: 'text/plain; charset=utf-8', html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', ts: 'text/javascript; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml' };

createServer((request, response) => {
  void (async () => {
    const [path, query] = (request.url ?? '/').split('?') as [string, string | undefined];
    // The explainer is at its own place, so that what it names beside itself is found there.
    if (path === '/') {
      response.writeHead(302, { location: '/site/index.html' });
      return response.end();
    }
    // The face as a page for a conversation (bindings/mcp.md section 7c), with the shop's presenters: built once, here.
    if (path === '/site/face-app.html') {
      try {
        faceAppPage ??= faceApp({ presenters: 'examples/shop/presenters.ts' });
        const page = await faceAppPage;
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        return response.end(page);
      } catch (error) {
        faceAppPage = undefined;
        response.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
        return response.end(error instanceof Error ? error.message : 'The page could not be built.');
      }
    }
    const wanted = path.slice(1);
    // Only these folders, and never a step up.
    // The specification and the bindings are read as they are written.
    const match = /^(src|web|examples|site)\/([a-z0-9-]+\/)*[a-z0-9-]+\.(html|css|ts|js|json|svg)$/.exec(wanted) ?? /^(bindings\/|examples\/[a-z0-9-]+\/)?[a-zA-Z0-9-]+\.(md)$/.exec(wanted);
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
    const extension = wanted.slice(wanted.lastIndexOf('.') + 1);
    const raw = query === 'raw';
    response.writeHead(200, { 'content-type': raw ? 'text/plain; charset=utf-8' : TYPES[extension] ?? 'text/plain', 'cache-control': 'no-cache' });
    response.end(extension === 'ts' && !raw ? stripTypeScriptTypes(text) : text);
  })();
}).listen(port, '127.0.0.1', () => {
  process.stderr.write(`The site is on http://127.0.0.1:${port}.\n`);
  // The showcase's React door is a build of examples/react, which a fresh clone does not have.
  if (!existsSync(new URL('examples/react/dist/door.js', PACKAGE))) process.stderr.write('The showcase\'s React client is not built: run pnpm build:react.\n');
});
