/**
 * Bindings and transports. A binding is how the protocol's requests are written; a transport carries them.
 *
 *     resources(options)   the HTTP binding: a scene is a resource at its address, an action one under it
 *     messages()           the protocol as JSON messages, `{"id": 1, "read": {"address": "/"}}`
 *     mcp(options)         the Model Context Protocol: four tools, `read`, `act`, `destroy` and `check`
 *
 *     http({ path })       HTTP, under a path: a server of one's own calls the handler
 *     http({ port, context, path })   HTTP, on a server of the library's own (Node)
 *     http(url, { headers })          HTTP, to a server: `libretto(messages(), http(url))`
 *     stdio({ context })   a process's input and output, one message to a line (Node)
 *     stdio([command, ...arguments])  a program started, spoken to on its input and output (Node)
 *
 * The message bindings, `messages` and `mcp`, ride any transport that carries JSON. `resources` needs HTTP's own
 * shape, a method, a path and a status, and rides only `http`.
 *
 * Nothing here listens or reads a stream: `handlerOf` gives a binding as a function a transport calls, and the
 * transports that need Node are in node/serve.ts.
 */
import { messagesHandler, type MessageHandler } from './messages.ts';
import { mcpBinding, type McpOptions } from './mcp.ts';
import { pathOf, resourcesHandler, type HTTPHandler, type HTTPRequest, type ResourcesHandler, type ResourcesOptions } from './resources.ts';
import type { Protocol } from './scenes.ts';
import type { Json } from './types.ts';

/** The HTTP binding, with its options. */
export type Resources = { readonly binding: 'resources'; readonly options: ResourcesOptions };
/** The protocol as JSON messages. */
export type Messages = { readonly binding: 'messages' };
/** The Model Context Protocol, with its options. */
export type Mcp<Context> = { readonly binding: 'mcp'; readonly options: McpOptions<Context> };
/** A binding that carries messages, which any transport of JSON carries. */
export type MessageBinding<Context> = Messages | Mcp<Context>;
export type Binding<Context> = Resources | MessageBinding<Context>;

/** The HTTP binding: each scene a resource at its address, each of its actions one under it. */
export const resources = (options: ResourcesOptions = {}): Resources => ({ binding: 'resources', options });
/** The protocol as JSON messages. */
export const messages = (): Messages => ({ binding: 'messages' });
/** The Model Context Protocol. A model reads the first scene first, unless `first` says another address. */
export const mcp = <Context>(options: McpOptions<Context>): Mcp<Context> => ({ binding: 'mcp', options });

/** HTTP under a path, for a server of one's own: it listens, and gives the context with each call. */
export type HTTPMount = { readonly transport: 'http'; readonly path: string };

/** HTTP on a server of the library's own: where it listens, the path it serves under, and each request's context. */
export type HTTPListen<Context> = HTTPMount & ({ readonly port: number; readonly host?: string } | { readonly socket: string }) & {
  /** The context a request is made with, from the request: who is asking, from its headers, say. */
  readonly context: (request: HTTPRequest) => Context | Promise<Context>;
  readonly limit?: number;
};

export type HTTPMountOptions = {
  /** Where the binding is mounted, such as `/libretto`, with no `/` at its end. The root where it is not given. */
  readonly path?: string;
};
export type HTTPListenOptions<Context> = HTTPMountOptions & ({
  /** The port it listens on, on `host`, which is `127.0.0.1` where it is not given. */
  readonly port: number;
  readonly host?: string;
} | {
  /** A Unix domain socket's path, which it listens on. */
  readonly socket: string;
}) & {
  readonly context: (request: HTTPRequest) => Context | Promise<Context>;
  /** The most bytes a request's body holds: a longer one is answered 413. 1 MB where it is not given. */
  readonly limit?: number;
};

const REFUSED = Symbol.for('libretto.http.refused');

/**
 * What a context function throws to refuse a request before the app sees it: `refuse(401, 'Sign in first.')`. The
 * server answers with that status and a problem document with the sentence, and `headers` beside, such as
 * `www-authenticate`. Anything else a context function throws is a failure, answered 500.
 */
export class HTTPRefusal extends Error {
  readonly [REFUSED] = true;
  readonly status: number;
  readonly headers: { readonly [name: string]: string };
  constructor(status: number, sentence: string, headers: { readonly [name: string]: string } = {}) {
    super(sentence);
    if (!Number.isInteger(status) || status < 400 || status > 599) throw new Error(`A refusal's status is from 400 to 599: not ${status}.`);
    this.status = status;
    this.headers = headers;
  }
}

/** Refuses a request from a context function: throw what it gives. */
export const refuse = (status: number, sentence: string, headers?: { readonly [name: string]: string }): HTTPRefusal => new HTTPRefusal(status, sentence, headers);

/** Whether a thrown value is a refusal, wherever the library that made it was loaded from. */
export const isHTTPRefusal = (error: unknown): error is HTTPRefusal => typeof error === 'object' && error !== null && (error as { [REFUSED]?: boolean })[REFUSED] === true;

/**
 * A Unix domain socket's URL, as Python's `requests-unixsocket` writes it: `http+unix://`, the socket's path with each
 * `/` as `%2F`, then the path on the server. `http+unix://%2Frun%2Fapp.sock/messages` is `/messages` on `/run/app.sock`.
 * Undefined for any other URL.
 */
export function socketOf(url: string): { readonly socket: string; readonly path: string } | undefined {
  const found = /^http\+unix:\/\/([^/]+)(\/.*)?$/.exec(url);
  if (found === null) return undefined;
  return { socket: decodeURIComponent(found[1] as string), path: found[2] ?? '/' };
}

/** HTTP to a server, at a URL (`http+unix://` under Node): what `libretto` connects over, in a browser too. */
export type HTTPClient<Context> = { readonly transport: 'http'; readonly url: string; readonly headers?: (context: Context) => { readonly [name: string]: string } };

export type HTTPClientOptions<Context> = {
  /**
   * The headers a request is sent with, from the context it is made as: who is asking, say. A browser sends its
   * cookies with a request to its own origin by itself. The scene list and the shapes are asked with none.
   */
  readonly headers?: (context: Context) => { readonly [name: string]: string };
};

/**
 * HTTP: to a server at a URL; under a path for a server of one's own; or, with a place to listen and a context, a
 * server of the library's own.
 */
export function http<Context = void>(url: string, options?: HTTPClientOptions<Context>): HTTPClient<Context>;
export function http(options?: HTTPMountOptions): HTTPMount;
export function http<Context>(options: HTTPListenOptions<Context>): HTTPListen<Context>;
export function http<Context>(given: string | HTTPMountOptions | HTTPListenOptions<Context> = {}, client: HTTPClientOptions<Context> = {}): HTTPClient<Context> | HTTPMount | HTTPListen<Context> {
  if (typeof given === 'string') return { transport: 'http', url: given, ...(client.headers === undefined ? {} : { headers: client.headers }) };
  const options = given;
  const listens = 'port' in options || 'socket' in options;
  if (listens && !('context' in options)) throw new Error('A server of the library\'s own gives each request a context: give `context`, a function of the request.');
  if ('port' in options && 'socket' in options) throw new Error('Give a port or a socket, and not both.');
  return { ...options, transport: 'http', path: pathOf(options.path) };
}

const JSON_TYPE = 'application/json';

/**
 * A message binding over HTTP: one message a POST to the path itself, its answer the response's body. A message that
 * asks for no answer, an MCP notification, is answered 202 with nothing.
 */
function messagesOverHTTP<Context>(handle: MessageHandler<Context>, path: string, unreadable: () => Json, origins: readonly string[] | undefined): HTTPHandler<Context> {
  const at = path === '' ? '/' : path;
  return async (context, request) => {
    if ((request.path.split('?')[0] as string) !== at) return undefined;
    // A page on another site may not reach the binding through the person's browser (MCP's rule against DNS
    // rebinding): a request that says where it comes from is taken only from an origin that is listed.
    if (origins !== undefined) {
      const origin = request.headers?.origin;
      if (origin !== undefined && !origins.includes(Array.isArray(origin) ? origin.join(', ') : origin as string)) return [403, { 'content-type': 'text/plain; charset=utf-8' }, 'This origin may not reach the server.'];
    }
    if (request.method.toUpperCase() !== 'POST') return [405, { allow: 'POST' }, ''];
    let message: Json;
    try {
      message = JSON.parse(request.body ?? '') as Json;
    } catch {
      return [400, { 'content-type': JSON_TYPE }, JSON.stringify(unreadable())];
    }
    const answer = await handle(context, message);
    return answer === undefined ? [202, {}, ''] : [200, { 'content-type': JSON_TYPE }, JSON.stringify(answer)];
  };
}

/** What a message binding answers to a message that is not JSON. */
export function unreadableOf(binding: MessageBinding<unknown>): () => Json {
  return binding.binding === 'messages'
    ? () => ({ error: 'A message is JSON, such as {"read": {"address": "/"}}.' })
    : () => ({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: a message is JSON.' } });
}

/** A message binding as a function: one message, as one context, and its answer. */
export function messageHandlerOf<Context>(protocol: Protocol<Context>, binding: MessageBinding<Context>): MessageHandler<Context> {
  if (binding.binding === 'messages') return messagesHandler(protocol);
  const first = protocol.scenes[0];
  const { origins: _origins, ...options } = binding.options;
  const made = mcpBinding(protocol, { ...(first === undefined ? {} : { first: first.address }), ...options });
  return (context, message, peer) => made.handle(context, message, peer);
}

/** A binding over HTTP, under a path, as a function a server calls. */
export function httpHandlerOf<Context>(protocol: Protocol<Context>, binding: Resources, path: string): ResourcesHandler<Context>;
export function httpHandlerOf<Context>(protocol: Protocol<Context>, binding: Binding<Context>, path: string): HTTPHandler<Context>;
export function httpHandlerOf<Context>(protocol: Protocol<Context>, binding: Binding<Context>, path: string): HTTPHandler<Context> {
  if (binding.binding === 'resources') return resourcesHandler(protocol, binding.options, path);
  const origins = binding.binding === 'mcp' ? binding.options.origins ?? [] : undefined;
  return messagesOverHTTP(messageHandlerOf(protocol, binding), pathOf(path), unreadableOf(binding as MessageBinding<unknown>), origins);
}

