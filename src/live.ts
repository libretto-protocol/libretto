/**
 * Scenes as live objects, over their calls (`toCalls`), as HTTP is: `toLive(scenes)` gives a function for each scene,
 * by its name, which opens it for a context. An open scene holds its state as plain values, each action a function
 * that takes it, each link to another of the app's scenes a function that opens that scene. Every action goes through
 * the calls, so through the same checks as one sent over HTTP.
 *
 * A live scene is the scene as it was read: an action answers what the protocol answers, and the scene is read again
 * to see what changed. An action is taken on the version that was read, so one taken after the scene changed is
 * refused as `stale`.
 */
import { MARK } from './apply.ts';
import { isList, isObject, partName } from './json.ts';
import { toCalls, type Calls, type Scene } from './scenes.ts';
import type { ActAnswer, Json, JsonGroup, Path, ReadAnswer } from './types.ts';

/** A refusal of a read, as an error: its sentence, and its code. */
export class Refused extends Error {
  readonly code: string | undefined;

  constructor(sentence: string, code: string | undefined) {
    super(sentence);
    this.code = code;
  }
}

/** Opens the scene at `address` as live objects. A refused read throws `Refused`; a scene that moved is followed. */
async function live<Context>(calls: Calls<Context>, context: Context, address: string): Promise<Live> {
  const answer = await calls.read(context, { address }) as ReadAnswer & JsonGroup;
  if (typeof answer.moved === 'string') return live(calls, context, answer.moved);
  if (typeof answer.version !== 'string') throw new Refused(answer.sentence as string, answer.code as string | undefined);
  const at = answer.version;

  const alive = (node: Json, path: Path): unknown => {
    if (isList(node)) return node.map((item, index) => alive(item, [...path, isObject(item) && typeof item.id === 'string' ? item.id : String(index)]));
    if (!isObject(node)) return node;
    const name = node[MARK] === 'action' ? 'action' : partName(node);
    if (name === 'action') return (input?: JsonGroup): Promise<ActAnswer> => calls.act(context, { address, path, at, ...(input === undefined ? {} : { input }) });
    if (name === 'link' && typeof node.to === 'string' && node.to.startsWith('/')) return () => live(calls, context, node.to as string);
    const out: { [key: string]: unknown } = {};
    for (const key of Object.keys(node)) if (key !== MARK) out[key] = alive(node[key] as Json, [...path, key]);
    return out;
  };
  return alive(answer.tree as Json, []) as Live;
}

/** An open scene: its state as values, its actions and links as functions. */
export type Live = { readonly [key: string]: unknown };

/** Scenes as live objects: for each scene, by its name, a function that opens it for a context. */
export function toLive<Context>(scenes: readonly Scene<Context>[]): { readonly [name: string]: (context: Context) => Promise<Live> } {
  const calls = toCalls(scenes);
  const opens: { [name: string]: (context: Context) => Promise<Live> } = {};
  for (const { name, address } of scenes) opens[name] = context => live(calls, context, address);
  return opens;
}
