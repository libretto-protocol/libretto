/**
 * A protocol as objects, as HTTP is a protocol over HTTP: `toObjects(protocol)` gives a function for each scene, by its
 * name, which opens it for a context, and the protocol itself as `$protocol`. An open scene holds its state as plain values, each action a function
 * that takes it, with `check` to ask whether it would be taken, each link to another of the app's scenes a function
 * that opens that scene. Every action goes through
 * the protocol, so through the same checks as one sent over HTTP.
 *
 * An open scene stays current with what it does: after each of its actions, taken or refused, the scene is read again
 * and the object is brought up to date in place, its groups and rows too, a row matched by its `id`, so a reference to
 * any of them still holds. An action is taken on the scene as it is when the action arrives, not on the version last
 * read, so it is never refused as `stale`. What others change shows after the scene's next action, or once the scene's
 * `$refresh()` reads it again.
 */
import { MARK } from './apply.ts';
import { isList, isObject, partName } from './json.ts';
import type { Protocol } from './scenes.ts';
import type { ActAnswer, CheckAnswer, Json, JsonGroup, Path, ReadAnswer } from './types.ts';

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

/** Reads a scene's tree. A refused read throws `Refused`; a scene that moved is followed. */
async function readTree<Context>(protocol: Protocol<Context>, context: Context, address: string): Promise<{ address: string; tree: Json }> {
  const answer = await protocol.read(context, { address }) as ReadAnswer & JsonGroup;
  if (typeof answer.moved === 'string') return readTree(protocol, context, answer.moved);
  if (typeof answer.version !== 'string') throw new Refused(answer.sentence as string, answer.code as string | undefined);
  return { address, tree: answer.tree as Json };
}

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

/** Opens the scene at `address` as live objects. */
async function live<Context>(protocol: Protocol<Context>, context: Context, address: string): Promise<Live> {
  const first = await readTree(protocol, context, address);
  const at = first.address;
  const root: Group = {};

  const refresh = async (): Promise<Live> => {
    update(root, (await readTree(protocol, context, at)).tree, []);
    return root;
  };

  const act = async (path: Path, input?: JsonGroup): Promise<ActAnswer> => {
    const answer = await protocol.act(context, { address: at, path, ...(input === undefined ? {} : { input }) });
    await refresh();
    return answer;
  };

  /** A node as live: a value as it is, an action or a link as a function, a group or a list as a new object. */
  const fresh = (node: Json, path: Path): unknown => {
    const kind = kindOf(node);
    if (kind === 'value') return node;
    if (kind === 'action') {
      const take = (input?: JsonGroup): Promise<ActAnswer> => act(path, input);
      // `check` says whether the action would be taken with these arguments, and does nothing.
      take.check = (input?: JsonGroup): Promise<CheckAnswer> => protocol.check(context, { address: at, path, ...(input === undefined ? {} : { input }) });
      return take;
    }
    if (kind === 'link') return () => live(protocol, context, (node as JsonGroup).to as string);
    const made = kind === 'list' ? [] : {};
    update(made, node, path);
    return made;
  };

  /** What `node` is at `path` as live, reusing `kept` where it is the same kind: an object updated, a function as it is. */
  const into = (kept: unknown, node: Json, path: Path): unknown => {
    const kind = kindOf(node);
    if ((kind === 'action' || kind === 'link') && typeof kept === 'function') return kept;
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

  update(root, first.tree, []);
  // `$refresh` reads the scene again, for what others changed. A member's name starts with a letter, so none is called
  // so; it is not enumerable, so the scene prints as its tree.
  Object.defineProperty(root, '$refresh', { value: refresh });
  return root;
}

/** The objects of an app: a function for each scene, by its name, which opens it; and `$protocol`, which they use. */
export type Objects<Context> = { readonly [name: string]: (context: Context) => Promise<Live> } & { readonly $protocol: Protocol<Context> };

/**
 * A protocol as objects: for each scene, by its name, a function that opens it for a context. `$protocol` is the
 * protocol underneath, for its requests as they are; no scene can be called so, as a scene's name starts with a
 * letter, and it is not enumerable, so the app prints as its scenes.
 */
export function toObjects<Context>(protocol: Protocol<Context>): Objects<Context> {
  const opens: { [name: string]: (context: Context) => Promise<Live> } = {};
  for (const { name, address } of protocol.scenes) opens[name] = context => live(protocol, context, address);
  Object.defineProperty(opens, '$protocol', { value: protocol });
  return opens as Objects<Context>;
}
