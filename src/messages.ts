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
 *     {"id": 6, "watch": {"address": "/increment"}}
 *     {"id": 6, "version": "…", "tree": {…}}          the scene at once, and then, unasked, each time it changes:
 *     {"watch": 6, "version": "…", "tree": {…}}
 *     {"id": 7, "unwatch": {"watch": 6}}
 *     {"id": 7, "stopped": true}
 *
 * A watch needs an `id`, which names it, and a transport that keeps a connection, such as stdio, to send what changes;
 * its watches end with the connection. A read held over such a connection for a change (`wait`, and no `settled`) is
 * answered at once, as the scene stands, when the other side sends its last message: nobody is left to follow the
 * scene (spec 6.1 lets a server answer sooner), and the held read is withdrawn with its `signal`, so the connection
 * ends without one waiting out its time. A read with `settled` is still held: it asks for what the scene comes to.
 *
 * A message that is none of these is answered with `error`, a sentence.
 */
import { isObject } from './json.ts';
import type { Peer } from './mcp.ts';
import type { Protocol } from './scenes.ts';
import type { ActRequest, CheckRequest, Json, JsonGroup, ReadRequest, Signal } from './types.ts';

/** The engine's `AbortController`, which every engine with timers has, and so every one that holds a read. */
const engine = globalThis as { AbortController?: new () => { readonly signal: Signal; abort(): void } };

/**
 * A binding of messages: one message, as one context, and its answer, or undefined where it asks for none. `peer` is
 * the transport's connection, where it keeps one, for a binding that asks the other side something itself.
 */
export type MessageHandler<Context> = (context: Context, message: Json, peer?: Peer) => Promise<Json | undefined>;

const REQUESTS = ['read', 'act', 'check', 'watch', 'unwatch', 'scenes', 'shape'] as const;

/** Each member a request may give that this binding checks for its kind, and what it is (spec 6.1, 6.2). */
const KINDS: ReadonlyArray<[string, (value: unknown) => boolean, string]> = [
  ['since', value => typeof value === 'string', 'a version, a string'],
  ['wait', value => typeof value === 'number' && Number.isFinite(value) && value >= 0, 'a number of seconds, not negative'],
  ['settled', value => typeof value === 'boolean', 'true or false'],
  ['at', value => typeof value === 'string', 'a version, a string'],
  ['key', value => typeof value === 'string', 'a string'],
  ['input', value => isObject(value as Json), 'an object'],
];

/** Why a request's member is not of its kind, or undefined where each is (messages.md section 2). */
function wrongKind(request: JsonGroup): string | undefined {
  for (const [name, fits, what] of KINDS) {
    if (request[name] !== undefined && !fits(request[name])) return `"${name}" is ${what}.`;
  }
  return undefined;
}

/** A protocol as messages. */
export function messagesHandler<Context>(protocol: Protocol<Context>): MessageHandler<Context> {
  // Each connection's watches, by their ids, as each id is written.
  const watching = new WeakMap<Peer, Map<string, () => void>>();
  const watchesOf = (peer: Peer): Map<string, () => void> => {
    let found = watching.get(peer);
    if (found === undefined) {
      const made = new Map<string, () => void>();
      watching.set(peer, made);
      void peer.closed.then(() => { for (const stop of made.values()) stop(); made.clear(); });
      found = made;
    }
    return found;
  };
  // Each connection's reads held for a change, each by how to answer it early, and whether its other side has ended.
  type Held = { ended: boolean; readonly early: Set<() => void> };
  const holding = new WeakMap<Peer, Held>();
  const heldOf = (peer: Peer): Held => {
    let found = holding.get(peer);
    if (found === undefined) {
      const made: Held = { ended: false, early: new Set() };
      holding.set(peer, made);
      void peer.ending.then(() => {
        made.ended = true;
        for (const early of made.early) early();
        made.early.clear();
      });
      found = made;
    }
    return found;
  };

  return async (context, message, peer) => {
    const id = isObject(message) && message.id !== undefined ? { id: message.id as Json } : {};
    const said = (answer: object): JsonGroup => ({ ...id, ...answer } as JsonGroup);
    if (!isObject(message)) return said({ error: 'A message is a JSON object, such as {"read": {"address": "/"}}.' });
    const named = REQUESTS.filter(each => message[each] !== undefined);
    if (named.length !== 1) return said({ error: `A message names one request: ${REQUESTS.join(', ')}.` });
    const kind = named[0] as typeof REQUESTS[number];
    const request = message[kind];
    if (!isObject(request)) return said({ error: `"${kind}" holds an object, its request's members.` });
    if (kind === 'scenes') return said({ scenes: protocol.scenes });
    if (kind === 'unwatch') {
      const stop = peer === undefined ? undefined : watchesOf(peer).get(JSON.stringify(request.watch));
      if (stop === undefined) return said({ error: '"unwatch" names a watch of this connection by its id: {"watch": 6}.' });
      stop();
      watchesOf(peer as Peer).delete(JSON.stringify(request.watch));
      return said({ stopped: true });
    }
    if (kind === 'shape') return said({ shape: await protocol.shape() });
    if (typeof request.address !== 'string') return said({ error: `"${kind}" names its scene by "address", such as "/".` });
    const wrong = wrongKind(request);
    if (wrong !== undefined) return said({ error: wrong });
    if (kind === 'read') {
      const asked = request as ReadRequest;
      const Withdraw = engine.AbortController;
      if (peer === undefined || asked.wait === undefined || asked.settled === true || Withdraw === undefined) return said(await protocol.read(context, asked));
      const { ended, early } = heldOf(peer);
      const { wait: _wait, ...now } = asked;
      if (ended) return said(await protocol.read(context, now));
      const withdraw = new Withdraw();
      const held = protocol.read(context, asked, withdraw.signal);
      held.catch(() => {}); // Where the other side has gone first, what the held read comes to is nobody's.
      let answerEarly = (): void => {};
      const gone = new Promise<undefined>(resolve => { answerEarly = () => resolve(undefined); });
      early.add(answerEarly);
      const answer = await Promise.race([held, gone]).finally(() => early.delete(answerEarly));
      if (answer !== undefined) return said(answer);
      withdraw.abort();
      return said(await protocol.read(context, now));
    }
    if (kind === 'watch') {
      if (peer === undefined) return said({ error: 'A watch needs a transport that keeps a connection, such as stdio.' });
      if (!('id' in id)) return said({ error: 'A watch needs an "id", which names it.' });
      const key = JSON.stringify(id.id);
      const watches = watchesOf(peer);
      if (watches.has(key)) return said({ error: `A watch of this connection is already named ${key}.` });
      // The first answer is the request's; each after it is sent unasked, named by the watch.
      let first: JsonGroup | undefined;
      const stop = await protocol.watch(context, { address: request.address }, answer => {
        if (first === undefined) first = said(answer);
        else peer.send({ watch: id.id, ...answer } as JsonGroup);
      });
      if (first !== undefined && typeof first.version === 'string') watches.set(key, stop);
      return first;
    }
    // A path with a position is well formed but names no action: the protocol refuses it (spec 3.8).
    if (!Array.isArray(request.path) || !request.path.every(step => typeof step === 'string' || typeof step === 'number')) {
      return said({ error: `"${kind}" names its action by "path", a list of steps such as ["increment"].` });
    }
    return said(kind === 'act' ? await protocol.act(context, request as ActRequest) : await protocol.check(context, request as CheckRequest));
  };
}
