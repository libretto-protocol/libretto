/**
 * The library under Node: everything `src/index.ts` has, and the transports that listen, which need Node's own
 * modules. `@viliai/libretto` is this file under Node and `src/index.ts` elsewhere, so a page never loads `node:http`.
 *
 *     const app = await libretto(scenes)
 *     await app.serve(messages(), stdio({ context }))
 *     await app.serve(mcp({ name, version }), stdio({ context }))
 *     await app.serve(mcp({ name, version }), http({ port, path: '/mcp', context: request => … }))
 *     await app.serve(resources({ swagger: true }), http({ port, context: request => … }))
 *
 * `serve` resolves once it serves, with `close()` and `closed`, and over HTTP the `url` it listens at. `app.close()`
 * ends everything the app serves.
 *
 *     const remote = await libretto(messages(), stdio(['node', 'server.js']))
 *
 * connects to an app a program serves on its input and output: the program is started, and ended by `close()`. The
 * program's process has one context, so a remote over stdio is given none: its objects open as `home()`.
 */
import { createServer, request as httpRequest, type IncomingMessage } from 'node:http';
import { httpHandlerOf, messageHandlerOf, socketOf, unreadableOf, type HTTPClient, type HTTPListen, type MessageBinding, type Messages, type Resources } from '../src/bindings.ts';
import { appOf, protocolFor, type Libretto as Base, type LibrettoOptions } from '../src/libretto.ts';
import { httpConnection, remoteOf, type Post } from '../src/remote.ts';
import type { HTTPRequest } from '../src/resources.ts';
import type { Protocol, Scene } from '../src/scenes.ts';
import { serveStdio, stdioConnection } from './stdio.ts';

export * from '../src/index.ts';

/** A process's input and output, one message to a line, every message made with one context. */
export type Stdio<Context> = {
  readonly transport: 'stdio';
  readonly context: Context;
  /** Where messages come from, and where answers go: the process's own input and output where they are not given. */
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
};

export type StdioOptions<Context> = Omit<Stdio<Context>, 'transport'>;

/** A program to start, and speak to over its input and output: the program, then each argument. */
export type StdioClient = { readonly transport: 'stdio'; readonly command: readonly string[] };

/**
 * A process's input and output: this one's, which a model's host or a program starts for one context; or, given a
 * command, a program's, which this process starts.
 */
export function stdio(command: readonly string[]): StdioClient;
export function stdio<Context>(options: StdioOptions<Context>): Stdio<Context>;
export function stdio<Context>(given: readonly string[] | StdioOptions<Context>): StdioClient | Stdio<Context> {
  if (Array.isArray(given)) return { transport: 'stdio', command: [...given] };
  return { ...given as StdioOptions<Context>, transport: 'stdio' };
}

/** What a transport serves, once it does. */
export type Serving = {
  /** Stops serving: no new message or request is taken. It resolves once it has stopped. */
  readonly close: () => Promise<void>;
  /** Resolves once serving has stopped: `close` was called, or the input ended. */
  readonly closed: Promise<void>;
};

/** What HTTP serves: also where it listens, and Swagger UI's address where the binding serves it. */
export type HTTPServing = Serving & { readonly url: string; readonly swagger?: string };

export interface Libretto<Context> extends Base<Context> {
  /**
   * Serves a binding on a transport, until it is closed. A message binding rides `stdio` or `http`; `resources`
   * rides only `http`.
   */
  serve(binding: MessageBinding<Context>, transport: Stdio<Context>): Promise<Serving>;
  serve(binding: Resources | MessageBinding<Context>, transport: HTTPListen<Context>): Promise<HTTPServing>;
}

/** A request of Node's server as plain values, its body read whole. */
async function requestOf(req: IncomingMessage): Promise<HTTPRequest> {
  const body = (await Array.fromAsync(req.setEncoding('utf8'))).join('');
  return { method: req.method ?? 'GET', path: req.url ?? '/', body, headers: req.headers };
}

/**
 * A binding on a server of the library's own: each request made with the context `context` gives, 404 for a path
 * that is none of the binding's, and 500 where the app fails. It resolves once it listens, and fails where it cannot,
 * a port another server holds for one.
 */
async function serveHTTP<Context>(protocol: Protocol<Context>, binding: Resources | MessageBinding<Context>, transport: HTTPListen<Context>): Promise<HTTPServing> {
  const handle = httpHandlerOf(protocol, binding, transport.path);
  const server = createServer(async (req, res) => {
    try {
      const request = await requestOf(req);
      const answer = await handle(await transport.context(request), request);
      if (answer === undefined) return res.writeHead(404).end();
      const [status, headers, said] = answer;
      res.writeHead(status, headers).end(said);
    } catch (error) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(error instanceof Error ? error.message : 'The server failed.');
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).once('listening', () => { server.off('error', reject); resolve(); });
    if ('socket' in transport) server.listen(transport.socket);
    else server.listen(transport.port, transport.host ?? '127.0.0.1');
  });
  const closed = new Promise<void>(resolve => server.once('close', () => resolve()));
  const under = (path: string): string => 'socket' in transport
    ? `unix:${transport.socket}:${path === '' ? '/' : path}`
    : `http://${transport.host ?? '127.0.0.1'}:${transport.port}${path}`;
  const swagger = 'swagger' in handle ? handle.swagger : undefined;
  return {
    url: under(transport.path),
    ...(typeof swagger === 'string' ? { swagger: under(swagger) } : {}),
    close: () => { server.close(); server.closeAllConnections(); return closed; },
    closed,
  };
}

/** A message binding on this process's input and output. Nothing but the binding's messages is written to the output. */
async function serveOnStdio<Context>(protocol: Protocol<Context>, binding: MessageBinding<Context>, transport: Stdio<Context>): Promise<Serving> {
  const handle = messageHandlerOf(protocol, binding);
  return serveStdio((message, peer) => handle(transport.context, message, peer), {
    unreadable: unreadableOf(binding as MessageBinding<unknown>),
    ...(transport.input === undefined ? {} : { input: transport.input }),
    ...(transport.output === undefined ? {} : { output: transport.output }),
  });
}

/** An app on a protocol, with `serve`, and a `close` that ends what it serves. */
function servingOf<Context>(protocol: Protocol<Context>): Libretto<Context> {
  const app = appOf(protocol);
  const servings = new Set<Serving>();
  const serve = async (binding: Resources | MessageBinding<Context>, transport: Stdio<Context> | HTTPListen<Context>): Promise<Serving> => {
    let serving: Serving;
    if (transport.transport === 'http') serving = await serveHTTP(protocol, binding, transport);
    else if (binding.binding === 'resources') throw new Error('resources() rides only http: it needs a method, a path and a status.');
    else serving = await serveOnStdio(protocol, binding, transport);
    servings.add(serving);
    void serving.closed.then(() => servings.delete(serving));
    return serving;
  };
  return {
    ...app,
    serve: serve as Libretto<Context>['serve'],
    close: async () => {
      await Promise.all([...servings].map(each => each.close()));
      await app.close();
    },
  };
}

/** A POST over a Unix socket, its URL written as `http+unix://` (`socketOf`). */
const postOnSocket: Post = (url, init) => new Promise((resolve, reject) => {
  const { socket, path } = socketOf(url) as { socket: string; path: string };
  const sent = httpRequest({ socketPath: socket, path, method: init.method, headers: init.headers }, response => {
    void Array.fromAsync(response.setEncoding('utf8')).then(parts => {
      const text = parts.join('');
      resolve({ status: response.statusCode ?? 0, text: async () => text });
    }, reject);
  });
  sent.once('error', reject);
  sent.end(init.body);
});

/** An app, with `serve`: from its scenes, a server's over HTTP, or a program's over its input and output. */
export async function libretto<Context>(scenes: readonly Scene<Context>[], options?: LibrettoOptions): Promise<Libretto<Context>>;
export async function libretto<Context>(binding: Messages, transport: HTTPClient<Context>): Promise<Libretto<Context>>;
export async function libretto(binding: Messages, transport: StdioClient): Promise<Libretto<void>>;
export async function libretto<Context>(given: readonly Scene<Context>[] | Messages, other?: LibrettoOptions | HTTPClient<Context> | StdioClient): Promise<Libretto<Context>> {
  if (!Array.isArray(given) && other !== undefined && 'command' in other) {
    if ((given as Messages).binding !== 'messages') throw new Error('An app is reached as messages().');
    const connection = stdioConnection(other.command);
    // A program that cannot be started, or does not answer as the binding does, ends here.
    try {
      return servingOf(await remoteOf(connection) as Protocol<Context>);
    } catch (error) {
      await connection.close().catch(() => {});
      throw error;
    }
  }
  if (!Array.isArray(given) && other !== undefined && 'url' in other && socketOf(other.url) !== undefined) {
    if ((given as Messages).binding !== 'messages') throw new Error('An app is reached as messages().');
    return servingOf(await remoteOf(httpConnection(other.url, other.headers, postOnSocket)));
  }
  return servingOf(await protocolFor(given, other as LibrettoOptions | HTTPClient<Context> | undefined));
}
