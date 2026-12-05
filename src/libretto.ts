/**
 * The way in: `libretto(scenes)` is an app's protocol (scenes.ts), with a method for each door that needs no
 * transport. Each method calls the door's own function, which takes any protocol, wherever it was made:
 *
 *     const app = libretto(scenes)                 read, act and check
 *     app.toObjects()                              toObjects(app)
 *     app.toHTTPEndpoints({ swagger })             toHTTPEndpoints(app, options)
 *     app.toMCPHandler({ name, version })          toMCPHandler(app, options)
 *     app.toMessageHandler()                       toMessageHandler(app)
 *
 * `libretto(scenes, { types })` gives the scenes the types their code says (`libretto types`).
 *
 * Under Node, `libretto` also has the doors that open a server (node/index.ts).
 */
import type { McpBinding, McpOptions } from './mcp.ts';
import { toMessageHandler, type MessageHandler } from './messages.ts';
import { toObjects, type Objects } from './objects.ts';
import { protocolOf, toHTTPEndpoints, toMCPHandler, withTypes, type Endpoint, type HTTPEndpointsOptions, type Protocol, type Scene, type Types } from './scenes.ts';

export interface Libretto<Context> extends Protocol<Context> {
  toObjects(): Objects<Context>;
  toHTTPEndpoints(options?: HTTPEndpointsOptions): { readonly [route: string]: Endpoint<Context> };
  toMCPHandler(options: McpOptions<Context>): McpBinding<Context>;
  toMessageHandler(): MessageHandler<Context>;
}

export type LibrettoOptions = {
  /**
   * What the app's code says of its scenes' types, as `libretto types` writes it, or `typesOf` reads it (node/generator.ts):
   * each scene's context and its actions' inputs. A scene's own schemas win.
   */
  readonly types?: Types;
};

/** An app's protocol, from its scenes, with its doors as methods. */
export function libretto<Context>(scenes: readonly Scene<Context>[], options: LibrettoOptions = {}): Libretto<Context> {
  const protocol = protocolOf(options.types === undefined ? scenes : withTypes(scenes, options.types));
  return {
    ...protocol,
    toObjects: () => toObjects(protocol),
    toHTTPEndpoints: options => toHTTPEndpoints(protocol, options),
    toMCPHandler: options => toMCPHandler(protocol, options),
    toMessageHandler: () => toMessageHandler(protocol),
  };
}
