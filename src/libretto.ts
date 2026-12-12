/**
 * The way in: `await libretto(scenes)` connects to an app made of its scenes, here; `await libretto(protocol)` to one
 * whose protocol is someone's own (watched.ts); `await libretto(url)` to one a server serves (remote.ts),
 * and under Node `libretto(stdio([command]))` to one a program serves. Either is the app's protocol (scenes.ts), with:
 *
 *     app.toObjects()                              the protocol as objects, a program's own view of it
 *     app.handler(rest(), http({ path }))          a binding as a function a server of one's own calls
 *     app.handler(mcp({ name, version }), http({ path }))
 *     app.handler(messages())                      (context, message) → answer
 *     await app.watch(context, { address }, answer => …)   → stop
 *     await app.changed()                          reads every watched scene again
 *     await app.close()
 *
 * `libretto(scenes, { types })` gives the scenes the types their code says (`libretto types`).
 *
 * A watch kept on this side, of a protocol with no `watch` of its own or of a server over HTTP, follows its scene with
 * a held read always out (watched.ts). `close()` stops the following: a program that watches such an app, objects
 * included, closes it when it is done, or its process stays up.
 *
 * Under Node, the app also has `serve`, which listens on a transport of its own (node/index.ts).
 */
import { httpHandlerOf, messageHandlerOf, socketOf, type HTTPClientOptions, type HTTPMount, type MessageBinding, type Rest } from './bindings.ts';
import type { MessageHandler } from './messages.ts';
import { toObjects, type Objects } from './objects.ts';
import type { HTTPHandler, RestHandler } from './resources.ts';
import { httpTarget } from './target.ts';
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
  handler(binding: Rest, http?: HTTPMount): RestHandler<Context>;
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
  function handler(binding: Rest | MessageBinding<Context>, http?: HTTPMount): unknown {
    if (http !== undefined || binding.binding === 'rest') return httpHandlerOf(protocol, binding, http?.path ?? '');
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

/** The protocol of an app: made of its scenes, or implemented by the caller. */
export async function protocolFor<Context>(
  given: readonly Scene<Context>[] | ProtocolOf<Context>, options: LibrettoOptions = {},
): Promise<Protocol<Context>> {
  if (isProtocol(given)) return completed(given as ProtocolOf<Context>);
  if (!Array.isArray(given)) throw new Error('Give an app module’s scenes, a protocol, or a transport target.');
  return protocolOf(options.types === undefined ? given : withTypes(given, options.types));
}

export function clientOptions<Context>(
  binding: 'messages' | HTTPClientOptions<Context> | undefined, options: HTTPClientOptions<Context>,
): HTTPClientOptions<Context> {
  if (typeof binding === 'string' && binding !== 'messages') throw new Error('Only messages can reach a Libretto app.');
  return typeof binding === 'object' ? binding : options;
}

export async function libretto<Context>(scenes: readonly Scene<Context>[], options?: LibrettoOptions): Promise<Libretto<Context>>;
export async function libretto<Context>(protocol: ProtocolOf<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(target: string | number, options?: HTTPClientOptions<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(target: string | number, binding: 'messages', options?: HTTPClientOptions<Context>): Promise<Libretto<Context>>;
export async function libretto<Context>(
  given: readonly Scene<Context>[] | ProtocolOf<Context> | string | number,
  other?: LibrettoOptions | HTTPClientOptions<Context> | 'messages', options: HTTPClientOptions<Context> = {},
): Promise<Libretto<Context>> {
  if (typeof given === 'string' || typeof given === 'number') {
    const url = httpTarget(given);
    if (socketOf(url)) throw new Error('Unix sockets require Node.');
    const client = clientOptions(other as HTTPClientOptions<Context> | 'messages', options);
    return appOf(await remoteOf(httpConnection(url, client.headers)));
  }
  return appOf(await protocolFor(given, other as LibrettoOptions));
}
