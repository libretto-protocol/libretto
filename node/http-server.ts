/**
 * The library's own HTTP server, which `serve` and the `libretto` command both listen with: each request read into
 * plain values, its body no longer than a limit, its context made from it, and its answer from the first handler that
 * has one. A context function may refuse a request (`refuse` in bindings.ts), answered with its status. Any other
 * failure is answered 500 with no word of what failed, which goes to the error stream instead.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { isHTTPRefusal } from '../src/bindings.ts';
import type { HTTPHandler, HTTPRequest } from '../src/resources.ts';

/** The most bytes a request's body holds where no limit is given: 1 MB. */
export const LIMIT = 1048576;

/** A request's body, or undefined where it holds more than `limit` bytes. */
const bodyOf = (req: IncomingMessage, limit: number): Promise<string | undefined> => new Promise((resolve, reject) => {
  if (Number(req.headers['content-length'] ?? 0) > limit) return resolve(undefined);
  const parts: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size <= limit) return void parts.push(chunk);
    req.pause();
    resolve(undefined);
  });
  req.once('end', () => resolve(Buffer.concat(parts).toString('utf8')));
  req.once('error', reject);
});

/**
 * A server that answers from `handlers`, asked in order (it is called again for each request, so they may change
 * under it), each request made with the context `context` gives. 404 where no handler answers, 413 where the body is
 * more than `limit` bytes, 500 where the app or the context fails.
 */
export function httpServerOf<Context>(
  handlers: () => readonly HTTPHandler<Context>[],
  context: (request: HTTPRequest) => Context | Promise<Context>,
  limit: number = LIMIT,
): Server {
  return createServer(async (req, res) => {
    try {
      const body = await bodyOf(req, limit);
      if (body === undefined) {
        res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
        return res.end(`A request's body holds at most ${limit} bytes.`, () => req.destroy());
      }
      const request: HTTPRequest = { method: req.method ?? 'GET', path: req.url ?? '/', body, headers: req.headers };
      let made: Context;
      try {
        made = await context(request);
      } catch (error) {
        if (!isHTTPRefusal(error)) throw error;
        const body = JSON.stringify({ sentence: error.message, code: 'refused', status: error.status, detail: error.message });
        return res.writeHead(error.status, { ...error.headers, 'content-type': 'application/problem+json' }).end(body);
      }
      for (const handle of handlers()) {
        const answer = await handle(made, request);
        if (answer === undefined) continue;
        const [status, headers, said] = answer;
        return res.writeHead(status, headers).end(said);
      }
      res.writeHead(404).end();
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('The server failed.');
    }
  });
}
