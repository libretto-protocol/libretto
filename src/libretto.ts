/**
 * The way in: `libretto(scenes)` is an app's protocol (scenes.ts), with a method for each door that needs no
 * transport. Each method calls the door's own function, which takes any protocol, wherever it was made:
 *
 *     const app = libretto(scenes)                 read, act and check
 *     app.toObjects()                              toObjects(app)
 *     app.toHTTPEndpoints({ swagger })             toHTTPEndpoints(app, options)
 *     app.toMCPHandler({ name, version })          toMCPHandler(app, options)
 *
 * Under Node, `libretto` also has the doors that open a server (node/index.ts).
 */
import type { McpBinding, McpOptions } from './mcp.ts';
import { toObjects, type Objects } from './objects.ts';
import { protocolOf, toHTTPEndpoints, toMCPHandler, type Endpoint, type HTTPEndpointsOptions, type Protocol, type Scene } from './scenes.ts';

export interface Libretto<Context> extends Protocol<Context> {
  toObjects(): Objects<Context>;
  toHTTPEndpoints(options?: HTTPEndpointsOptions): { readonly [route: string]: Endpoint<Context> };
  toMCPHandler(options: McpOptions<Context>): McpBinding<Context>;
}

/** An app's protocol, from its scenes, with its doors as methods. */
export function libretto<Context>(scenes: readonly Scene<Context>[]): Libretto<Context> {
  const protocol = protocolOf(scenes);
  return {
    ...protocol,
    toObjects: () => toObjects(protocol),
    toHTTPEndpoints: options => toHTTPEndpoints(protocol, options),
    toMCPHandler: options => toMCPHandler(protocol, options),
  };
}
