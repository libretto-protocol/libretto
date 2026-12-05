/**
 * HTTP on Node: a request handler for Node's own server (`createServer` of `node:http`). Libretto has no server of its
 * own; the app's code makes Node's, and listens on a port or a Unix domain socket as with any other handler. The
 * handler also streams a scene's changes to a reader that asks for `text/event-stream`, each event an ordinary read's
 * answer.
 *
 * Which seat sent a request is the caller's to say, from the request's headers: the binding knows no credentials.
 */
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { http, problem as refusal, type HttpRequest } from '../src/http.ts';
import type { AppMap } from '../src/map.ts';
import { asksLibretto, plain } from '../src/plain.ts';
import type { JsonGroup, ReadAnswer, Server } from '../src/types.ts';

export type HandlerOptions<Seat> = {
  /** The seat a request is made as, from its headers, or undefined where it proves none: it is then refused with 401. */
  readonly seat: (headers: HttpRequest['headers']) => Seat | undefined;
  /** The longest a read is held, in seconds, and how long a stream waits before it says it is still there. 30 where it is not given. */
  readonly longest?: number;
  /** The most bytes a request's body may hold. One mebibyte where it is not given. */
  readonly most?: number;
  /** `false`: a browser that asks for a page is not given the face (web/face.ts). It is given it where this is not said. */
  readonly face?: boolean;
  /**
   * An app's presenters for the face: a module, by its path in this package (such as `examples/shop/presenters.ts`),
   * loaded before the face, which registers each presenter with `present` (web/present.ts).
   */
  readonly presenters?: string;
  /**
   * The app's map (src/map.ts). With it, a request that does not ask for Libretto's own form is answered by the plain
   * web API, its OpenAPI document is served at `/.libretto/openapi.json`, and Swagger UI for it at `/.libretto/api`.
   */
  readonly map?: AppMap;
};

/** Where the face's own files are served: a prefix no scene's address may have while the face is served. */
export const FACE_PREFIX = '/.libretto/';
const PACKAGE = new URL('../', import.meta.url);

/** The page a browser is given at a scene's address: it loads the face, which reads the same address as JSON. */
const facePage = (presenters: string | undefined): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Libretto</title>
<link rel="stylesheet" href="${FACE_PREFIX}web/face.css">
${presenters === undefined ? '' : `<script type="module" src="${FACE_PREFIX}${presenters}"></script>\n`}<script type="module" src="${FACE_PREFIX}web/page.ts"></script>
</head>
<body><main id="face"></main></body>
</html>
`;

/** Swagger UI for the plain API, loaded from a CDN by this page alone: it reads the OpenAPI document and calls the live server. */
const SWAGGER = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';
const apiPage = (): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>API</title>
<link rel="stylesheet" href="${SWAGGER}/swagger-ui.css">
</head>
<body style="margin: 0">
<div id="swagger"></div>
<script src="${SWAGGER}/swagger-ui-bundle.js"></script>
<script>
fetch('${FACE_PREFIX}openapi.json').then(response => response.json()).then(spec => {
  spec.servers = [{ url: location.origin }];
  spec.components = { ...spec.components, securitySchemes: { seat: { type: 'http', scheme: 'bearer', description: 'Your credential, as this server takes it.' } } };
  spec.security = [{ seat: [] }];
  SwaggerUIBundle({ spec, dom_id: '#swagger', tryItOutEnabled: true, displayRequestDuration: true, defaultModelsExpandDepth: 0 });
});
</script>
</body>
</html>
`;

/** One of the face's files: the face, its look, and the library's own source it imports, its types taken out. */
async function faceFile(path: string): Promise<{ readonly type: string; readonly body: string } | undefined> {
  // The library's source, the face, and the examples, by their place in this package; never a step up.
  const match = /^(src|web|examples)\/([a-z0-9-]+\/)*[a-z0-9-]+\.(ts|css)$/.exec(path);
  if (match === null) return undefined;
  let text: string;
  try {
    text = await readFile(new URL(path, PACKAGE), 'utf8');
  } catch {
    return undefined;
  }
  return path.endsWith('.css') ? { type: 'text/css; charset=utf-8', body: text } : { type: 'text/javascript; charset=utf-8', body: stripTypeScriptTypes(text) };
}

const headersOf = (request: IncomingMessage): { [name: string]: string | undefined } => {
  const found: { [name: string]: string | undefined } = {};
  for (const [name, value] of Object.entries(request.headers)) found[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  return found;
};

const bodyOf = (request: IncomingMessage, most: number): Promise<string | undefined> => new Promise((resolve, reject) => {
  const chunks: Buffer[] = [];
  let size = 0;
  request.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > most) {
      resolve(undefined);
      request.destroy();
    } else chunks.push(chunk);
  });
  request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  request.on('error', reject);
});

const pause = (milliseconds: number): Promise<void> => new Promise(resolve => setTimeout(resolve, milliseconds));

/**
 * A handler for Node's own HTTP server, answering for a Libretto server:
 *
 *     createServer(handler(server, { seat })).listen(8787);
 */
export function handler<Seat>(server: Server<Seat>, options: HandlerOptions<Seat>): RequestListener {
  const longest = options.longest ?? 30;
  const most = options.most ?? 1024 * 1024;
  const binding = http(server, { longest });
  const plainApi = options.map === undefined ? undefined : plain(server, options.map);

  const problem = (response: ServerResponse, status: number, sentence: string): void => {
    response.writeHead(status, { 'content-type': 'application/problem+json' });
    response.end(JSON.stringify({ sentence, status, detail: sentence }));
  };

  /**
   * A scene's changes as a stream of events, until the reader goes or the scene can no longer be read. The first read
   * is made before anything is written, so that a scene this seat cannot read is answered with its refusal's status,
   * and a browser's own event-stream client, which reconnects whenever a stream ends, stops (bindings/http.md section 4).
   */
  const stream = async (seat: Seat, request: HttpRequest, response: ServerResponse, gone: () => boolean): Promise<void> => {
    const of = binding.readOf(request);
    if (typeof of === 'string') return problem(response, 422, of);
    // A reader that comes back says the last version it had, as the event stream's own header.
    const back = request.headers['last-event-id'];
    const returning = back !== undefined && back !== '';
    let since = returning ? back : of.since;
    const readFrom = (from: string | undefined, wait: number): Promise<ReadAnswer & JsonGroup> => server.read(seat, {
      address: of.address,
      ...(from === undefined ? {} : { since: from }),
      ...(wait > 0 ? { wait } : {}),
      ...(of.part === undefined ? {} : { part: of.part }),
      ...(of.last === undefined ? {} : { last: of.last }),
    }) as Promise<ReadAnswer & JsonGroup>;

    let answer = await readFrom(since, 0);
    if (gone()) return;
    if (typeof answer.version !== 'string' && typeof answer.moved !== 'string') {
      const refused = refusal(answer);
      response.writeHead(refused.status, refused.headers);
      return void response.end(refused.body);
    }
    // A reader that comes back to a scene that has moved is told that this stream is over: `204` ends the event
    // stream's reconnecting. A reader that first asks is told where the scene is, as the first event.
    if (typeof answer.moved === 'string' && returning) {
      response.writeHead(204, { 'cache-control': 'no-store' });
      return void response.end();
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', incremental: '?1' });
    let busy = false;
    let first = true;
    while (!gone()) {
      if (typeof answer.version !== 'string') {
        // Another address, or a refusal, such as a seat that may no longer read the scene: said once, and the stream ends.
        response.end(`event: ${typeof answer.moved === 'string' ? 'moved' : 'refused'}\ndata: ${JSON.stringify(answer)}\n\n`);
        return;
      }
      const changed = answer.tree !== undefined || (Array.isArray(answer.changes) && answer.changes.length > 0) || (answer.busy === true) !== busy;
      busy = answer.busy === true;
      since = answer.version;
      if (changed || first) response.write(`id: ${answer.version}\ndata: ${JSON.stringify(answer)}\n\n`);
      else response.write(': still here\n\n');
      first = false;
      const started = Date.now();
      answer = await readFrom(since, longest);
      if (gone()) return;
      // A server that holds no read answers at once: the stream then looks again each second, and no faster.
      const quiet = typeof answer.version === 'string' && answer.tree === undefined && Array.isArray(answer.changes) && answer.changes.length === 0 && (answer.busy === true) === busy;
      if (quiet && Date.now() - started < 1000) await pause(1000);
    }
  };

  return (incoming, response) => {
    void (async () => {
      const headers = headersOf(incoming);
      const target = incoming.url ?? '/';
      const getting = (incoming.method ?? 'GET').toUpperCase() === 'GET';
      if (plainApi !== undefined && getting && target === `${FACE_PREFIX}api`) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        return response.end(apiPage());
      }
      if (plainApi !== undefined && getting && target === `${FACE_PREFIX}openapi.json`) {
        response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        return response.end(JSON.stringify(plainApi.openapi, null, 2));
      }
      if (options.face !== false && getting && target.startsWith(FACE_PREFIX)) {
        const file = await faceFile(target.slice(FACE_PREFIX.length).split('?')[0] as string);
        if (file === undefined) return problem(response, 404, 'There is no such file of the face.');
        response.writeHead(200, { 'content-type': file.type, 'cache-control': 'no-cache' });
        return response.end(file.body);
      }
      // A browser that asks for a page is given the face, which then reads this same address as JSON, as its seat.
      if (options.face !== false && getting && (headers.accept ?? '').includes('text/html')) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', vary: 'Accept' });
        return response.end(facePage(options.presenters));
      }
      const seat = options.seat(headers);
      if (seat === undefined) return problem(response, 401, 'This request says no seat that the server knows.');
      const request: HttpRequest = { method: incoming.method ?? 'GET', target: incoming.url ?? '/', headers };
      const method = request.method.toUpperCase();
      if (method === 'GET' && (headers.accept ?? '').includes('text/event-stream')) {
        let closed = false;
        response.on('close', () => { closed = true; });
        return stream(seat, request, response, () => closed);
      }
      const body = method === 'POST' ? await bodyOf(incoming, most) : '';
      if (body === undefined) return problem(response, 413, `A request's body holds at most ${most} bytes.`);
      const answer = plainApi !== undefined && !asksLibretto(request) ? await plainApi.handle(seat, { ...request, body }) : await binding.handle(seat, { ...request, body });
      response.writeHead(answer.status, answer.headers);
      response.end(answer.body);
    })().catch(error => {
      if (!response.headersSent) problem(response, 500, error instanceof Error ? error.message : 'The server failed.');
      else response.end();
    });
  };
}

// Under Node, `@viliai/libretto/http` is this file: the handler, and the binding's own parts as well.
export * from '../src/http.ts';
