/**
 * HTTP for a server, on Node: over a port, or over a Unix domain socket for programs on the same computer. It also
 * streams a scene's changes to a reader that asks for `text/event-stream`, each event an ordinary read's answer.
 *
 * Which seat sent a request is the caller's to say, from the request's headers: the binding knows no credentials.
 */
import { createServer, type IncomingMessage, type Server as NodeServer, type ServerResponse } from 'node:http';
import { http, tagOf, type HttpRequest } from '../src/http.ts';
import type { JsonGroup, ReadAnswer, Server } from '../src/types.ts';

export type HttpServeOptions<Seat> = {
  /** The seat a request is made as, from its headers, or undefined where it proves none: it is then refused with 401. */
  readonly seat: (headers: HttpRequest['headers']) => Seat | undefined;
  /** A port to listen on, on this computer only unless `host` says otherwise. */
  readonly port?: number;
  readonly host?: string;
  /** A Unix domain socket to listen on, in place of a port. The file must not be there yet. */
  readonly socket?: string;
  /** The longest a read is held, in seconds, and how long a stream waits before it says it is still there. 30 where it is not given. */
  readonly longest?: number;
  /** The most bytes a request's body may hold. One mebibyte where it is not given. */
  readonly most?: number;
};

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

/** Serves a server over HTTP, and answers once it is listening. */
export function serveHttp<Seat>(server: Server<Seat>, options: HttpServeOptions<Seat>): Promise<NodeServer> {
  const longest = options.longest ?? 30;
  const most = options.most ?? 1024 * 1024;
  const binding = http(server, { longest });

  const problem = (response: ServerResponse, status: number, sentence: string): void => {
    response.writeHead(status, { 'content-type': 'application/problem+json' });
    response.end(JSON.stringify({ sentence, status, detail: sentence }));
  };

  /** A scene's changes as a stream of events, until the reader goes or the scene can no longer be read. */
  const stream = async (seat: Seat, request: HttpRequest, response: ServerResponse, gone: () => boolean): Promise<void> => {
    const of = binding.readOf(request);
    if (typeof of === 'string') return problem(response, 422, of);
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    // A reader that comes back says the last version it had, as the event stream's own header.
    const back = request.headers['last-event-id'];
    let since = back !== undefined && back !== '' ? back : of.since;
    let busy = false;
    while (!gone()) {
      const started = Date.now();
      const answer = await server.read(seat, {
        address: of.address,
        ...(since === undefined ? {} : { since }),
        wait: longest,
        ...(of.part === undefined ? {} : { part: of.part }),
        ...(of.last === undefined ? {} : { last: of.last }),
      }) as ReadAnswer & JsonGroup;
      if (gone()) return;
      if (typeof answer.version !== 'string') {
        // Another address, or a refusal: said once, and the stream ends.
        response.end(`event: ${typeof answer.moved === 'string' ? 'moved' : 'refused'}\ndata: ${JSON.stringify(answer)}\n\n`);
        return;
      }
      const changed = answer.tree !== undefined || (Array.isArray(answer.changes) && answer.changes.length > 0) || (answer.busy === true) !== busy;
      busy = answer.busy === true;
      since = answer.version;
      if (changed) response.write(`id: ${answer.version}\ndata: ${JSON.stringify(answer)}\n\n`);
      else {
        response.write(': still here\n\n');
        // A server that holds no read answers at once: the stream then looks again each second, and no faster.
        if (Date.now() - started < 1000) await pause(1000);
      }
    }
  };

  const node = createServer((incoming, response) => {
    void (async () => {
      const headers = headersOf(incoming);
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
      const answer = await binding.handle(seat, { ...request, body });
      response.writeHead(answer.status, answer.headers);
      response.end(answer.body);
    })().catch(error => {
      if (!response.headersSent) problem(response, 500, error instanceof Error ? error.message : 'The server failed.');
      else response.end();
    });
  });

  return new Promise((resolve, reject) => {
    node.once('error', reject);
    const ready = (): void => { node.off('error', reject); resolve(node); };
    if (options.socket !== undefined) node.listen(options.socket, ready);
    else node.listen(options.port ?? 0, options.host ?? '127.0.0.1', ready);
  });
}

export { tagOf };
