/**
 * The library under Node: everything `src/index.ts` has, and the transports that listen, which need Node's own
 * modules. `@viliai/libretto` is this file under Node and `src/index.ts` elsewhere, so a page never loads `node:http`.
 *
 *     const app = await libretto(scenes)
 *     await app.serve('stdio', { context })
 *     await app.serve('stdio', 'mcp', { name, version, context })
 *     await app.serve('localhost:8791/mcp', 'mcp', { context: request => … })
 *     await app.serve(8791, 'rest', { swagger: true, context: request => … })
 *
 * `serve` resolves once it serves, with `close()` and `closed`, and over HTTP the `url` it listens at. `app.close()`
 * ends everything the app serves.
 *
 *     const remote = await libretto('stdio://node server.js')
 *
 * connects to an app a program serves on its input and output: the program is started, and ended by `close()`. The
 * program's process has one context, so a remote over stdio is given none: its objects open as `home()`.
 */
import { request as httpRequest } from 'node:http';
import { http, messages, mcp, rest, httpHandlerOf, messageHandlerOf, socketOf, unreadableOf, type Binding as CoreBinding, type HTTPClientOptions, type HTTPMount, type HTTPListen, type MessageBinding } from '../src/bindings.ts';
import { html, htmlHandler, type HTML, type HTMLOptions } from './html.ts';
import { listenPlace, transportOf } from './target.ts';
import type { McpOptions } from '../src/mcp.ts';
import type { HTTPHandler, HTTPRequest, RestOptions } from '../src/resources.ts';
import { appOf, clientOptions, protocolFor, type Libretto as Base, type LibrettoOptions } from '../src/libretto.ts';
import { httpConnection, remoteOf, type Post } from '../src/remote.ts';
import type { ProtocolOf } from '../src/watched.ts';
import type { Protocol, Scene } from '../src/scenes.ts';
import { httpServerOf } from './http-server.ts';
import { serveStdio, stdioConnection } from './stdio.ts';

export * from '../src/index.ts';
export type Binding<Context> = CoreBinding<Context> | HTML;
export { mcpPage } from './mcp-page.ts';
export { html, htmlPresenter, type HTML, type HTMLAt, type HTMLOptions, type HTMLPage, type HTMLPresenter, type HTMLRenderer, type HTMLScene } from './html.ts';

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

type StdioTarget = 'stdio' | 'stdio://';
type HTTPOptions<Context> = {
  readonly context?: Context | ((request: HTTPRequest) => Context | Promise<Context>);
  readonly limit?: number;
};
type StreamOptions<Context> = Pick<Stdio<Context>, 'input' | 'output'> & {
  readonly context?: Context | (() => Context | Promise<Context>);
};
type ServeOptions<Context, Target> = Target extends StdioTarget ? StreamOptions<Context> : HTTPOptions<Context>;
type Served<T> = T extends StdioTarget ? Serving : string extends T ? Serving : HTTPServing;

export interface Libretto<Context> extends Base<Context> {
  handler: Base<Context>['handler'] & ((binding: HTML, mount?: HTTPMount) => HTTPHandler<Context>);
  serve<T extends string | number>(target: T, binding: T extends StdioTarget ? never : 'html', options: ServeOptions<Context, T> & HTMLOptions): Promise<Served<T>>;
  serve<T extends string | number>(target: T, options?: ServeOptions<Context, T>): Promise<Served<T>>;
  serve<T extends string | number>(target: T, binding: 'messages', options?: ServeOptions<Context, T>): Promise<Served<T>>;
  serve<T extends string | number>(target: T, binding: 'mcp', options?: ServeOptions<Context, T> & Partial<McpOptions<Context>>): Promise<Served<T>>;
  serve<T extends string | number>(target: T, binding: T extends StdioTarget ? never : 'rest', options?: ServeOptions<Context, T> & RestOptions): Promise<Served<T>>;
}

/**
 * A binding on a server of the library's own (http-server.ts): each request made with the context `context` gives,
 * 404 for a path that is none of the binding's, 413 for a body over the limit, and 500 where the app fails, what
 * failed going to the error stream. It resolves once it listens, and fails where it cannot, a port another server
 * holds for one.
 */
async function serveHTTP<Context>(handle: HTTPHandler<Context>, transport: HTTPListen<Context>): Promise<HTTPServing> {
  const server = httpServerOf(() => [handle], transport.context, transport.limit);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).once('listening', () => { server.off('error', reject); resolve(); });
    if ('socket' in transport) server.listen(transport.socket);
    else server.listen(transport.port, transport.host ?? '127.0.0.1');
  });
  const closed = new Promise<void>(resolve => server.once('close', () => resolve()));
  const address = server.address();
  const host = 'host' in transport && transport.host ? transport.host : '127.0.0.1';
  const hostname = host.includes(':') ? '[' + host + ']' : host;
  const origin = 'socket' in transport ? 'http+unix://' + encodeURIComponent(transport.socket)
    : `http://${hostname}:${address && typeof address === 'object' ? address.port : transport.port}`;
  const under = (path: string): string => origin + (path || '/');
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
  const mounted = (binding: Binding<Context>, path: string) => binding.binding === 'html'
    ? htmlHandler(protocol, binding.options, path) : httpHandlerOf(protocol, binding, path);
  const handler = (binding: Binding<Context>, mount?: HTTPMount) =>
    mount || binding.binding === 'html' || binding.binding === 'rest' ? mounted(binding, mount?.path ?? '') : app.handler(binding);
  type Options = Partial<HTMLOptions> & HTTPOptions<Context> & Pick<Stdio<Context>, 'input' | 'output'> & Partial<McpOptions<Context>> & RestOptions;
  const serve = async (target: string | number, kind: 'messages' | 'mcp' | 'rest' | 'html' | Options = 'messages', options: Options = {}): Promise<Serving> => {
    const name = typeof kind === 'string' ? kind : 'messages';
    const { context = {} as Context, limit, input, output, ...settings } = typeof kind === 'object' ? kind : options;
    if (!['messages', 'rest', 'mcp', 'html'].includes(name)) throw new Error(`Unknown binding: ${name}.`);
    const binding = name === 'html' ? html(settings as HTMLOptions) : name === 'rest' ? rest(settings)
      : name === 'mcp' ? mcp({ name: 'libretto', version: '0', ...settings }) : messages();
    const transport = transportOf(target);
    const makeContext = typeof context === 'function'
      ? context as (request?: HTTPRequest) => Context | Promise<Context>
      : () => context as Context;
    let serving: Serving;
    if (transport.kind === 'stdio') {
      if (transport.command.length) throw new Error('Serve on this process with stdio.');
      if (binding.binding === 'rest' || binding.binding === 'html') throw new Error(binding.binding + ' needs HTTP.');
      const seat = await makeContext();
      serving = await serveOnStdio(protocol, binding, stdio({ context: seat, ...(input && { input }), ...(output && { output }) }));
    } else {
      const listener = http({
        ...listenPlace(transport), context: makeContext, ...(limit === undefined ? {} : { limit }),
      });
      serving = await serveHTTP(mounted(binding, listener.path), listener);
    }
    servings.add(serving);
    void serving.closed.then(() => servings.delete(serving));
    return serving;
  };
  return {
    ...app,
    handler: handler as Libretto<Context>['handler'],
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
  const withdraw = init.signal === undefined ? {} : { signal: init.signal as AbortSignal };
  const sent = httpRequest({ socketPath: socket, path, method: init.method, headers: init.headers, ...withdraw }, response => {
    void Array.fromAsync(response.setEncoding('utf8')).then(parts => {
      const text = parts.join('');
      resolve({ status: response.statusCode ?? 0, text: async () => text });
    }, reject);
  });
  sent.once('error', reject);
  sent.end(init.body);
});

/** An app, with `serve`: from its scenes, a protocol of someone's own, a server's over HTTP, or a program's over its input and output. */
export async function libretto<Context>(scenes: readonly Scene<Context>[], options?: LibrettoOptions): Promise<Libretto<Context>>;
export async function libretto<Context>(protocol: ProtocolOf<Context>): Promise<Libretto<Context>>;
export async function libretto(target: StdioClient | `stdio://${string}`, binding?: 'messages'): Promise<Libretto<void>>;
export async function libretto<Context>(target: string | number, options?: HTTPClientOptions<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(target: string | number, binding: 'messages', options?: HTTPClientOptions<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(
  given: readonly Scene<Context>[] | ProtocolOf<Context> | string | number | StdioClient,
  other?: LibrettoOptions | HTTPClientOptions<Context> | 'messages', options: HTTPClientOptions<Context> = {},
): Promise<Libretto<Context>> {
  const transport = typeof given === 'string' || typeof given === 'number' ? transportOf(given)
    : 'transport' in given && given.transport === 'stdio' && 'command' in given ? { kind: 'stdio' as const, command: given.command } : undefined;
  if (!transport) return servingOf(await protocolFor(given as ProtocolOf<Context> | readonly Scene<Context>[], other as LibrettoOptions));
  const client = clientOptions(other as HTTPClientOptions<Context> | 'messages', options);
  if (transport.kind === 'stdio') {
    if (!transport.command.length) throw new Error('Reaching stdio requires a command.');
    const connection = stdioConnection(transport.command);
    try {
      return servingOf(await remoteOf(connection) as Protocol<Context>);
    } catch (error) {
      await connection.close().catch(() => {});
      throw error;
    }
  }
  return servingOf(await remoteOf(httpConnection(transport.url, client.headers, transport.kind === 'socket' ? postOnSocket : undefined)));
}
