/**
 * The fetch adapter: an app's HTTP handlers as one function from a Web `Request` to a `Response`, the shape Next.js
 * route handlers, Remix, Hono, Bun, Deno and Cloudflare Workers expect.
 *
 *     const app = await libretto(scenes)
 *     const handle = fetchHandler([
 *       app.handler(rest(), http({ path: '/api' })),
 *       app.handler(mcp({ name: 'shop', version: '1' }), http({ path: '/mcp' })),
 *     ], { context: request => ({ user: request.headers?.['x-user'] }) })
 *
 *     export default { fetch: handle }               // Cloudflare Workers, Bun
 *     Deno.serve(handle)                             // Deno
 *     export { handle as GET, handle as POST }       // a Next.js route handler
 *
 * It does what the library's own Node server does (node/http-server.ts): the request read into plain values, its body
 * no longer than a limit, its context made from it, and its answer from the first handler that has one. A context
 * function may refuse a request (`refuse`), answered with its status. 404 where no handler answers, 413 where the body
 * is more than the limit, 500 where the app or the context fails, with no word of what failed, which goes to the
 * console instead.
 */
import { isHTTPRefusal } from '../src/bindings.ts';
import type { HTTPHandler, HTTPRequest } from '../src/resources.ts';

/** The most bytes a request's body holds where no limit is given: 1 MB, as the Node server's. */
export const LIMIT = 1048576;

export type FetchOptions<Context> = {
  /**
   * The context each request is made with: one for every request, or a function of the request as the handlers see
   * it, its headers by lowercase name. `{}` where none is given.
   */
  readonly context?: Context | ((request: HTTPRequest) => Context | Promise<Context>);
  /** The most bytes a request's body holds. 1 MB where it is not given. */
  readonly limit?: number;
};

/** A request's body as text, or undefined where it holds more than `limit` bytes; it is read no further than that. */
async function bodyOf(request: Request, limit: number): Promise<string | undefined> {
  if (Number(request.headers.get('content-length') ?? 0) > limit) return undefined;
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return undefined;
    }
    parts.push(value);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(whole);
}

/** A status whose response has no body, which `Response` refuses one for. */
const bodiless = (status: number): boolean => status === 101 || status === 204 || status === 205 || status === 304;

/** An app's HTTP handlers, asked in order, as one function from a Web `Request` to a `Response`. */
export function fetchHandler<Context>(
  handlers: HTTPHandler<Context> | readonly HTTPHandler<Context>[],
  options: FetchOptions<Context> = {},
): (request: Request) => Promise<Response> {
  const list: readonly HTTPHandler<Context>[] = typeof handlers === 'function' ? [handlers] : handlers;
  const limit = options.limit ?? LIMIT;
  const given = options.context ?? {} as Context;
  const contextOf = typeof given === 'function'
    ? given as (request: HTTPRequest) => Context | Promise<Context>
    : () => given;

  return async request => {
    try {
      const body = await bodyOf(request, limit);
      if (body === undefined) {
        return new Response(`A request's body holds at most ${limit} bytes.`, { status: 413, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      const url = new URL(request.url);
      const headers: { [name: string]: string } = {};
      request.headers.forEach((value, name) => { headers[name] = value; });
      const plain: HTTPRequest = { method: request.method, path: url.pathname + url.search, body, headers };
      let made: Context;
      try {
        made = await contextOf(plain);
      } catch (error) {
        if (!isHTTPRefusal(error)) throw error;
        const said = JSON.stringify({ sentence: error.message, code: 'refused', status: error.status, detail: error.message });
        return new Response(said, { status: error.status, headers: { ...error.headers, 'content-type': 'application/problem+json' } });
      }
      for (const handle of list) {
        const answer = await handle(made, plain);
        if (answer === undefined) continue;
        const [status, answered, said] = answer;
        return new Response(bodiless(status) || said === '' ? null : said, { status, headers: answered });
      }
      return new Response(null, { status: 404 });
    } catch (error) {
      console.error(error);
      return new Response('The server failed.', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  };
}
