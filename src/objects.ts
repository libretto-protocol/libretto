/**
 * A protocol as objects: `toObjects(protocol)` gives a function for each scene, by its name, which opens it for a
 * context; `$open(address, context)`, which opens any address; and the protocol itself as `$protocol`. An open scene
 * holds its state as plain values, each action a function that takes it, with `check` to ask whether it would be
 * taken, each link to another of the app's scenes a function that opens that scene. Every action goes through the
 * protocol, so through the same checks as one sent over HTTP. Methods expose their title and description, and actions
 * also expose input and off. These properties follow the current tree.
 *
 * An open scene watches itself: whenever its version moves, by its own action, another's, or `changed()`, the object is
 * brought up to date in place, its groups and rows too, a row matched by its `id`, so a reference to any of them still
 * holds. After one of its own actions it is up to date by the time the action answers. An action is taken on the scene
 * as it is when the action arrives, not on the version last read, so it is never refused as `stale`.
 *
 * `$version` is the version it holds, and `$subscribe(callback)` calls back each time it changes, until the function
 * it gives is called: what a framework needs to follow it (React's `useSyncExternalStore`).
 *
 * Opening an address that is open already for the same context gives the same object, counted; `$close()` gives it up,
 * and the last to give it up stops its watch. Contexts are the same where their JSON is, or, where a context has no
 * JSON, where they are one value.
 */
import { MARK } from './apply.ts';
import { isList, isObject, partName } from './json.ts';
import { unworded } from './presenter.ts';
import { addressOf, type AddressParams } from './addresses.ts';
import type { Protocol } from './scenes.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, Path, ReadAnswer } from './types.ts';
import { wholeAnswers } from './whole.ts';

/** A refusal of a read, as an error: its sentence, and its code. */
export class Refused extends Error {
  readonly code: string | undefined;

  constructor(sentence: string, code: string | undefined) {
    super(sentence);
    this.code = code;
  }
}

/** An open scene: its state as values, its actions and links as functions. */
export type Live = { readonly [key: string]: unknown };

type Group = { [key: string]: unknown };

export type LiveScene = Live & Own;

/** An open scene's own members beside its tree. A member's name starts with a letter, so none is called so. */
type Own = { readonly $version: string; $subscribe(callback: () => void): () => void; $close(): void };

/** What a node of a tree is, for a live object. */
const kindOf = (node: Json): 'value' | 'list' | 'group' | 'action' | 'link' => {
  if (isList(node)) return 'list';
  if (!isObject(node)) return 'value';
  if (node[MARK] === 'action') return 'action';
  return partName(node) === 'link' && typeof node.to === 'string' && node.to.startsWith('/') ? 'link' : 'group';
};

/** A row's step in a path: its `id`, or its place where it has none. */
const stepOf = (item: unknown, index: number): string =>
  isObject(item as Json) && typeof (item as Group).id === 'string' ? (item as Group).id as string : String(index);

/** What opens a scene, shared by every scene of one set of objects: the open ones, by address and context. */
type Opener<Context> = { readonly protocol: Protocol<Context>; readonly open: (address: string, context: Context) => Promise<LiveScene> };

/** Opens the scene at `address` as live objects, watching it. A refused read throws `Refused`; a scene that moved is followed. */
async function live<Context>(opener: Opener<Context>, context: Context, address: string, close: () => void, forget: () => void): Promise<LiveScene> {
  const { protocol } = opener;
  const root: Group = {};
  const callbacks = new Set<() => void>();
  let version = '';
  // What the watch said before the object was made: the first answer, or a newer one.
  let ready = false;
  let first: ReadAnswer & JsonGroup | undefined;

  const stop = await protocol.watch(context, { address }, wholeAnswers(protocol.read, context, address, given => {
    const answer = given as ReadAnswer & JsonGroup;
    if (!ready) { first = answer; return; }
    // A scene that is no longer there keeps what it last held.
    if (typeof answer.version !== 'string') return;
    version = answer.version;
    update(root, answer.tree as Json, []);
    for (const callback of callbacks) callback();
  }));
  const answer = first as ReadAnswer & JsonGroup;
  // Where the scene moved, or is not there, nothing is open at this address.
  if (typeof answer.moved === 'string') { stop(); forget(); return opener.open(answer.moved, context); }
  if (typeof answer.version !== 'string') { stop(); forget(); throw new Refused(answer.sentence as string, answer.code as string | undefined); }

  const act = (path: Path, input?: JsonGroup): Promise<ActAnswer> =>
    protocol.act(context, { address, path, ...(input === undefined ? {} : { input }) });

  // Methods keep their identity while their metadata and link destination follow the scene.
  const methods = new WeakMap<object, { kind: 'action' | 'link'; node: JsonGroup }>();
  const method = (kind: 'action' | 'link', node: JsonGroup, call: object): object => {
    const current = { kind, node };
    methods.set(call, current);
    const fields = kind === 'action'
      ? ['title', 'description', 'input', 'off'] : ['title', 'description'];
    for (const field of fields) {
      Object.defineProperty(call, field, { get: () => current.node[field] });
    }
    return call;
  };

  /**
   * A node as live: a value as it is, an action or a link as a function, a group or a list as a new object. A value,
   * a group or a list with words is what it holds; its actions keep their paths, through the part.
   */
  const fresh = (node: Json, path: Path): unknown => {
    const own = unworded(node);
    if (own.step !== undefined) return fresh(own.node, [...path, own.step]);
    const kind = kindOf(node);
    if (kind === 'value') return node;
    if (kind === 'action') {
      const take = (input?: JsonGroup): Promise<ActAnswer> => act(path, input);
      // `check` says whether the action would be taken with these arguments, and does nothing.
      take.check = (input?: JsonGroup): Promise<CheckAnswer> => protocol.check(context, { address, path, ...(input === undefined ? {} : { input }) });
      return method(kind, node as JsonGroup, take);
    }
    if (kind === 'link') {
      const open = () => opener.open(methods.get(open)!.node.to as string, context);
      return method(kind, node as JsonGroup, open);
    }
    const made = kind === 'list' ? [] : {};
    update(made, node, path);
    return made;
  };

  /** What `node` is at `path` as live, reusing `kept` where it is the same kind: an object updated, a function as it is. */
  const into = (kept: unknown, node: Json, path: Path): unknown => {
    const own = unworded(node);
    if (own.step !== undefined) return into(kept, own.node, [...path, own.step]);
    const kind = kindOf(node);
    if ((kind === 'action' || kind === 'link') && typeof kept === 'function') {
      const current = methods.get(kept);
      if (current?.kind === kind) {
        current.node = node as JsonGroup;
        return kept;
      }
    }
    if ((kind === 'group' || kind === 'list') && typeof kept === 'object' && kept !== null && Array.isArray(kept) === (kind === 'list')) {
      update(kept, node, path);
      return kept;
    }
    return fresh(node, path);
  };

  /** Brings a live group or list up to date with `node`, in place. */
  function update(was: unknown, node: Json, path: Path): void {
    if (Array.isArray(was)) {
      const byStep = new Map(was.map((item, index) => [stepOf(item, index), item]));
      const now = (node as Json[]).map((item, index) => into(byStep.get(stepOf(item, index)), item, [...path, stepOf(item, index)]));
      was.splice(0, was.length, ...now);
      return;
    }
    const group = was as Group;
    const members = node as JsonGroup;
    for (const key of Object.keys(group)) if (!Object.prototype.hasOwnProperty.call(members, key)) delete group[key];
    for (const key of Object.keys(members)) if (key !== MARK) group[key] = into(group[key], members[key] as Json, [...path, key]);
  }

  version = answer.version;
  update(root, answer.tree as Json, []);
  ready = true;
  // The scene's own members are not enumerable, so it prints as its tree.
  Object.defineProperties(root, {
    $version: { get: () => version },
    $subscribe: { value: (callback: () => void) => { callbacks.add(callback); return () => { callbacks.delete(callback); }; } },
    $close: { value: () => close() },
  });
  stopOf.set(root, stop);
  return root as LiveScene;
}

/** Each open scene's watch, stopped by its last user. */
const stopOf = new WeakMap<object, () => void>();

let counted = 0;

/** A context as a key: its JSON, or where it has none, the value itself. */
function keyOf(context: unknown, others: WeakMap<object, number>): string {
  try {
    return `json:${JSON.stringify(context, (_key, value: unknown) => {
      if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') throw new Error('no JSON');
      return value;
    })}`;
  } catch {
    const value = context as object;
    if (!others.has(value)) others.set(value, ++counted);
    return `value:${others.get(value)}`;
  }
}

/**
 * The objects of an app: a function for each scene, by its name, which opens it; `$open`, which opens any address; and
 * `$protocol`, which they use.
 */
export type Objects<Context> = { readonly [name: string]: (context: Context, params?: AddressParams) => Promise<LiveScene> } & {
  readonly $open: (address: string, context: Context) => Promise<LiveScene>;
  readonly $protocol: Protocol<Context>;
};

/**
 * A protocol as objects: for each scene, by its name, a function that opens it for a context, and `$open` for any
 * address. `$protocol` is the protocol underneath, for its requests as they are. Neither can be a scene's name, as a
 * scene's name starts with a letter, and neither is enumerable, so the app prints as its scenes.
 */
export function toObjects<Context>(protocol: Protocol<Context>): Objects<Context> {
  const open = new Map<string, { opened: Promise<LiveScene>; users: number }>();
  const others = new WeakMap<object, number>();
  const opener: Opener<Context> = {
    protocol,
    open: (address, context) => {
      const key = `${address}\u0000${keyOf(context, others)}`;
      const found = open.get(key);
      if (found !== undefined) { found.users++; return found.opened; }
      const close = (): void => {
        const each = open.get(key);
        if (each === undefined || --each.users > 0) return;
        open.delete(key);
        void each.opened.then(root => stopOf.get(root)?.(), () => {});
      };
      const opened = live(opener, context, address, close, () => { open.delete(key); });
      open.set(key, { opened, users: 1 });
      return opened;
    },
  };
  const opens: { [name: string]: (context: Context, params?: AddressParams) => Promise<LiveScene> } = {};
  for (const scene of protocol.scenes) {
    opens[scene.name] = async (context, params) => opener.open(addressOf(scene, params), context);
  }
  Object.defineProperty(opens, '$open', { value: opener.open });
  Object.defineProperty(opens, '$protocol', { value: protocol });
  return opens as unknown as Objects<Context>;
}
