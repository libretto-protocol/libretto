/**
 * The way in: `await libretto(scenes)` connects to an app made of its scenes, here; `await libretto(protocol)` to one
 * whose protocol is someone's own (watched.ts); `await libretto(messages(),
 * http(url))` to one a server serves (remote.ts), and under Node `libretto(messages(), stdio([command]))` to one a
 * program serves. Either is the app's protocol (scenes.ts), with:
 *
 *     app.toObjects()                              the protocol as objects, a program's own view of it
 *     app.handler(resources(), http({ path }))     a binding as a function a server of one's own calls
 *     app.handler(mcp({ name, version }), http({ path }))
 *     app.handler(messages())                      (context, message) → answer
 *     await app.watch(context, { address }, answer => …)   → stop
 *     await app.changed()                          reads every watched scene again
 *     await app.close()
 *
 * `libretto(scenes, { types })` gives the scenes the types their code says (`libretto types`).
 *
 * Under Node, the app also has `serve`, which listens on a transport of its own (node/index.ts).
 */
import { httpHandlerOf, messageHandlerOf, socketOf, type HTTPClient, type HTTPMount, type MessageBinding, type Messages, type Resources } from './bindings.ts';
import type { MessageHandler } from './messages.ts';
import { toObjects, type Objects } from './objects.ts';
import type { HTTPHandler, ResourcesHandler } from './resources.ts';
import { httpConnection, remoteOf } from './remote.ts';
import { completed, isProtocol, type ProtocolOf } from './watched.ts';
import { protocolOf, withTypes, type Protocol, type Scene, type Types } from './scenes.ts';

export interface Libretto<Context> extends Protocol<Context> {
  /** The protocol as objects: a function for each scene, by its name. */
  toObjects(): Objects<Context>;
  /**
   * A binding as a function a server calls, with the context and what the transport carries. Over `http` it answers a
   * request, or `undefined` for a path that is not the binding's; a message binding alone answers a message.
   */
  handler(binding: Resources, http?: HTTPMount): ResourcesHandler<Context>;
  handler(binding: MessageBinding<Context>, http: HTTPMount): HTTPHandler<Context>;
  handler(binding: MessageBinding<Context>): MessageHandler<Context>;
  /** Ends what the app holds open: its watches, and under Node what it serves. */
  close(): Promise<void>;
}

export type LibrettoOptions = {
  /**
   * What the app's code says of its scenes' types, as `libretto types` writes it, or `typesOf` reads it (node/generator.ts):
   * each scene's context and its actions' inputs. A scene's own schemas win.
   */
  readonly types?: Types;
};

/** An app on a protocol: the protocol's own members, and those that need no transport. */
export function appOf<Context>(protocol: Protocol<Context>): Libretto<Context> {
  function handler(binding: Resources | MessageBinding<Context>, http?: HTTPMount): unknown {
    if (http !== undefined || binding.binding === 'resources') return httpHandlerOf(protocol, binding, http?.path ?? '');
    return messageHandlerOf(protocol, binding);
  }
  return {
    read: protocol.read,
    act: protocol.act,
    check: protocol.check,
    watch: protocol.watch,
    changed: protocol.changed,
    scenes: protocol.scenes,
    shape: protocol.shape,
    toObjects: () => toObjects(protocol),
    handler: handler as Libretto<Context>['handler'],
    close: protocol.close,
  };
}

/** The protocol of an app: made of its scenes, or reached over HTTP. */
export async function protocolFor<Context>(given: readonly Scene<Context>[] | ProtocolOf<Context> | Messages, other: LibrettoOptions | HTTPClient<Context> | undefined): Promise<Protocol<Context>> {
  if (isProtocol(given)) return completed(given as ProtocolOf<Context>);
  if (Array.isArray(given)) {
    const options = (other ?? {}) as LibrettoOptions;
    return protocolOf(options.types === undefined ? given : withTypes(given, options.types));
  }
  const transport = other as HTTPClient<Context> | undefined;
  if ((given as Messages).binding !== 'messages' || transport?.transport !== 'http' || typeof transport.url !== 'string') {
    throw new Error('An app is reached as messages(), over http(url) or, under Node, stdio([command]).');
  }
  if (socketOf(transport.url) !== undefined) throw new Error('An app on a Unix socket is reached under Node only.');
  return remoteOf(httpConnection(transport.url, transport.headers));
}

/**
 * An app: from its scenes; from a protocol someone implements (watched.ts says what it may leave out); or a server's
 * over HTTP.
 */
export async function libretto<Context>(scenes: readonly Scene<Context>[], options?: LibrettoOptions): Promise<Libretto<Context>>;
export async function libretto<Context>(protocol: ProtocolOf<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(binding: Messages, transport: HTTPClient<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(given: readonly Scene<Context>[] | ProtocolOf<Context> | Messages, other?: LibrettoOptions | HTTPClient<Context>): Promise<Libretto<Context>> {
  return appOf(await protocolFor(given, other));
}
