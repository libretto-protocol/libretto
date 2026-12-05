/**
 * The library under Node: everything `src/index.ts` has, and the doors that open a server, which need Node's own
 * modules. `@viliai/libretto` is this file under Node and `src/index.ts` elsewhere, so a page never loads `node:http`.
 *
 *     const app = libretto(scenes)
 *     await app.toHTTPServer({ context, port })    toHTTPServer(app, options)
 *     await app.toMCPServer({ name, version, context })   toMCPServer(app, options)
 *     await app.toMessageServer({ context })        toMessageServer(app, options)
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { libretto as librettoOf, type Libretto as Base, type LibrettoOptions } from '../src/libretto.ts';
import type { McpOptions } from '../src/mcp.ts';
import { toHTTPHandler, type HTTPHandlerOptions } from '../src/http-handler.ts';
import { toMCPHandler, type Protocol, type Scene } from '../src/scenes.ts';
import { serveStdio, type StdioOptions } from './stdio.ts';
import { toMessageHandler } from '../src/messages.ts';

export * from '../src/index.ts';

export type HTTPServerOptions<Context> = HTTPHandlerOptions & {
  /** The context a request is made with: who is asking, from its headers, say. */
  readonly context: (request: IncomingMessage) => Context | Promise<Context>;
  /** Where it listens: a port, on `host`, which is `127.0.0.1` where it is not given; or a Unix domain socket's path. */
  readonly port?: number;
  readonly host?: string;
  readonly socket?: string;
};

/** Where a server listens, once it does: its address, and Swagger UI's and MCP's where they are served. */
export type HTTPServerStarted = {
  readonly server: Server;
  readonly url: string;
  readonly swagger?: string;
  readonly mcp?: string;
};

/**
 * A protocol over HTTP, as a server of its own: its handler (`toHTTPHandler`), each request made with the context
 * `context` gives, and 404 for a path that is none of the app's. It answers where it listens once it does, and fails
 * where it cannot, a port another server holds for one.
 */
export function toHTTPServer<Context>(protocol: Protocol<Context>, options: HTTPServerOptions<Context>): Promise<HTTPServerStarted> {
  if ((options.port === undefined) === (options.socket === undefined)) throw new Error('Give a port or a socket, and not both.');
  const handle = toHTTPHandler(protocol, options);
  const server = createServer(async (req, res) => {
    const body = (await Array.fromAsync(req.setEncoding('utf8'))).join('');
    const answer = await handle(await options.context(req), { method: req.method ?? 'GET', path: req.url ?? '/', body, headers: req.headers });
    if (answer === undefined) return res.writeHead(404).end();
    const [status, headers, said] = answer;
    res.writeHead(status, headers).end(said);
  });
  const base = options.base ?? '';
  const url = options.socket !== undefined ? `unix:${options.socket}:${base === '' ? '/' : base}` : `http://${options.host ?? '127.0.0.1'}:${options.port}${base}`;
  const under = (path: string): string => options.socket !== undefined ? `unix:${options.socket}:${base}${path}` : `http://${options.host ?? '127.0.0.1'}:${options.port}${base}${path}`;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', () => resolve({
      server,
      url,
      ...(options.swagger === true ? { swagger: under('/.libretto/api') } : {}),
      ...(options.mcp === undefined ? {} : { mcp: under('/.libretto/mcp') }),
    }));
    if (options.socket !== undefined) server.listen(options.socket);
    else server.listen(options.port, options.host ?? '127.0.0.1');
  });
}

export type MCPServerOptions<Context> = McpOptions<Context> & StdioOptions & {
  /** The context every request is made with: a model's host starts one process for one user. */
  readonly context: Context;
};

/**
 * A protocol over the Model Context Protocol, on this process's input and output (`toMCPHandler`). It answers once
 * the input has ended. Nothing but the protocol's messages is written to the output.
 */
export function toMCPServer<Context>(protocol: Protocol<Context>, options: MCPServerOptions<Context>): Promise<void> {
  const { context, input, output, ...rest } = options;
  const handler = toMCPHandler(protocol, rest);
  return serveStdio((message, peer) => handler.handle(context, message, peer), {
    ...(input === undefined ? {} : { input }),
    ...(output === undefined ? {} : { output }),
  });
}

export type MessageServerOptions<Context> = StdioOptions & {
  /** The context every message is made with. */
  readonly context: Context;
};

/**
 * A protocol as messages (`toMessageHandler`), one to a line on this process's input, each answer a line on its
 * output. It answers once the input has ended.
 */
export function toMessageServer<Context>(protocol: Protocol<Context>, options: MessageServerOptions<Context>): Promise<void> {
  const { context, input, output } = options;
  const handler = toMessageHandler(protocol);
  return serveStdio(message => handler.handle(context, message), {
    unreadable: () => ({ error: 'A message is one line of JSON.' }),
    ...(input === undefined ? {} : { input }),
    ...(output === undefined ? {} : { output }),
  });
}

export interface Libretto<Context> extends Base<Context> {
  toHTTPServer(options: HTTPServerOptions<Context>): Promise<HTTPServerStarted>;
  toMCPServer(options: MCPServerOptions<Context>): Promise<void>;
  toMessageServer(options: MessageServerOptions<Context>): Promise<void>;
}

/** An app's protocol, from its scenes, with its doors as methods, those that open a server too. */
export function libretto<Context>(scenes: readonly Scene<Context>[], options: LibrettoOptions = {}): Libretto<Context> {
  const app = librettoOf(scenes, options);
  return {
    ...app,
    toHTTPServer: options => toHTTPServer(app, options),
    toMCPServer: options => toMCPServer(app, options),
    toMessageServer: options => toMessageServer(app, options),
  };
}
