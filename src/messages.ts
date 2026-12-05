/**
 * The protocol as messages: each request a JSON object, named by its one member, and each answer the protocol's own,
 * with the request's `id` where it had one. Nothing in it is any transport's: `stdio` carries it one message to a
 * line, `http` one message to a POST, and so could a worker's messages or a socket.
 *
 *     {"id": 1, "read": {"address": "/increment"}}
 *     {"id": 1, "version": "…", "tree": {…}}
 *     {"id": 2, "act": {"address": "/increment", "path": ["increment"], "input": {"step": 2}}}
 *     {"id": 2, "taken": true, "version": "…"}
 *     {"id": 3, "check": {"address": "/increment", "path": ["increment"], "input": {"step": 0}}}
 *     {"id": 4, "scenes": {}}             the scenes there are, by name and address
 *     {"id": 5, "shape": {}}              each scene's shape, known ahead
 *
 * A message that is none of these is answered with `error`, a sentence.
 */
import { isObject } from './json.ts';
import type { Peer } from './mcp.ts';
import type { Protocol } from './scenes.ts';
import type { ActRequest, CheckRequest, Json, JsonGroup, ReadRequest } from './types.ts';

/**
 * A binding of messages: one message, as one context, and its answer, or undefined where it asks for none. `peer` is
 * the transport's connection, where it keeps one, for a binding that asks the other side something itself.
 */
export type MessageHandler<Context> = (context: Context, message: Json, peer?: Peer) => Promise<Json | undefined>;

const REQUESTS = ['read', 'act', 'check', 'scenes', 'shape'] as const;

/** A protocol as messages. */
export function messagesHandler<Context>(protocol: Protocol<Context>): MessageHandler<Context> {
  return async (context, message) => {
    const id = isObject(message) && message.id !== undefined ? { id: message.id as Json } : {};
    const said = (answer: object): JsonGroup => ({ ...id, ...answer } as JsonGroup);
    if (!isObject(message)) return said({ error: 'A message is a JSON object, such as {"read": {"address": "/"}}.' });
    const named = REQUESTS.filter(each => message[each] !== undefined);
    if (named.length !== 1) return said({ error: `A message names one request: ${REQUESTS.join(', ')}.` });
    const kind = named[0] as typeof REQUESTS[number];
    const request = message[kind];
    if (!isObject(request)) return said({ error: `"${kind}" holds an object, its request's members.` });
    if (kind === 'scenes') return said({ scenes: protocol.scenes });
    if (kind === 'shape') return said({ shape: await protocol.shape() });
    if (typeof request.address !== 'string') return said({ error: `"${kind}" names its scene by "address", such as "/".` });
    if (kind === 'read') return said(await protocol.read(context, request as ReadRequest));
    if (!Array.isArray(request.path) || !request.path.every(step => typeof step === 'string')) {
      return said({ error: `"${kind}" names its action by "path", a list of strings such as ["increment"].` });
    }
    return said(kind === 'act' ? await protocol.act(context, request as ActRequest) : await protocol.check(context, request as CheckRequest));
  };
}
