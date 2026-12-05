/**
 * The way in: `await libretto(scenes)` connects to an app, here a local one made of its scenes. It is the app's
 * protocol (scenes.ts), with:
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
import { httpHandlerOf, messageHandlerOf, type HTTPMount, type MessageBinding, type Resources } from './bindings.ts';
import type { MessageHandler } from './messages.ts';
import { toObjects, type Objects } from './objects.ts';
import type { HTTPHandler, ResourcesHandler } from './resources.ts';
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

/** An app, from its scenes. */
export async function libretto<Context>(scenes: readonly Scene<Context>[], options: LibrettoOptions = {}): Promise<Libretto<Context>> {
  return appOf(protocolOf(options.types === undefined ? scenes : withTypes(scenes, options.types)));
}
