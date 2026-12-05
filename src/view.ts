/**
 * A view (spec 6.6): a scene's tree with parts left out, for a reader that cannot take the whole scene.
 *
 * With `part`, every group on the way down holds only the key that leads on, and every list of rows on the way holds
 * only the row that leads on. With `last`, every list of rows that is longer holds only its last rows. A view is
 * still a tree of the written form: a path in it is the path the node has in the scene, so a difference between two
 * views is made and applied as any other.
 *
 * What a view shares with the tree it was made from is the same object, and neither is written to.
 */
import { MARK, memberOf, nameOf, put, rowAt } from './apply.ts';
import type { Cut, Json, JsonGroup, Path, Result, Step, ViewOf, Viewed } from './types.ts';

/** A view of a tree, and the lists it shortened. */
export type View = { readonly tree: JsonGroup; readonly cut: readonly Cut[] };

const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Whether a request asks for a view at all. */
export const asksView = (of: ViewOf): boolean => of.part !== undefined || of.last !== undefined;

/** Why a request's `part` and `last` are not what spec 6.6 takes, or undefined where they are. */
export function viewProblem(of: ViewOf): string | undefined {
  const { part, last } = of as { readonly part?: unknown; readonly last?: unknown };
  if (part !== undefined) {
    if (!Array.isArray(part)) return 'A `part` is a path: a list of strings.';
    for (const step of part) if (typeof step !== 'string') return 'A `part` is a path of strings: a key, or the `id` of a row.';
  }
  if (last !== undefined && (typeof last !== 'number' || !Number.isInteger(last) || last <= 0)) return 'A `last` is a whole number above zero.';
  return undefined;
}

/** Whether a list is a list of rows (spec 3.3): every item a group or a named part with an `id` no other item has. */
function isRows(list: readonly Json[]): boolean {
  const seen = new Set<string>();
  for (const item of list) {
    if (!isObject(item) || memberOf(item, MARK) === 'action') return false;
    const id = memberOf(item, 'id');
    if (typeof id !== 'string' || id === '' || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

/**
 * The view of a tree. It is refused, with a sentence, where `part` names nothing or goes into an action. The request
 * is expected to have passed `viewProblem`.
 */
export function view(tree: JsonGroup, of: ViewOf): Result<View> {
  const part = of.part ?? [];
  const { last } = of;
  const cut: Cut[] = [];
  const trail: Step[] = [];

  /** A node with its long lists of rows shortened: the same object where nothing under it was. */
  const shorten = (node: Json): Json => {
    if (last === undefined || node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      const rows = isRows(node);
      let from = 0;
      if (rows && node.length > last) {
        cut.push({ path: [...trail], count: node.length });
        from = node.length - last;
      }
      let made: Json[] | undefined = from > 0 ? [] : undefined;
      for (let index = from; index < node.length; index++) {
        const item = node[index] as Json;
        trail.push(rows ? memberOf(item as JsonGroup, 'id') as string : index);
        const short = shorten(item);
        trail.pop();
        if (short !== item && made === undefined) made = node.slice(0, index);
        if (made !== undefined) made.push(short);
      }
      return made ?? node;
    }
    const group = node as JsonGroup;
    if (memberOf(group, MARK) === 'action') return node;
    const names = Object.keys(group);
    let made: { [name: string]: Json } | undefined;
    for (let index = 0; index < names.length; index++) {
      const name = names[index] as string;
      if (name === MARK) continue;
      const member = group[name] as Json;
      trail.push(name.charCodeAt(0) === 36 ? name.slice(1) : name);
      const short = shorten(member);
      trail.pop();
      if (short === member) continue;
      if (made === undefined) {
        // A plain object keeps its members' order when one of them is set again, so the copy is in the same order.
        made = {};
        for (const each of names) put(made, each, group[each] as Json);
      }
      put(made, name, short);
    }
    return made ?? node;
  };

  // Down the part: each node on the way, the scene's top first.
  const way: Json[] = [tree];
  for (const step of part) {
    const here = way[way.length - 1] as Json;
    let next: Json | undefined;
    if (Array.isArray(here)) {
      const index = rowAt(here, step as string);
      next = index >= 0 ? here[index] : undefined;
    } else if (isObject(here) && memberOf(here, MARK) !== 'action') next = memberOf(here, nameOf(step as string));
    if (next === undefined) return { ok: false, sentence: `Nothing is at ${JSON.stringify(part)} now.` };
    way.push(next);
    trail.push(step);
  }

  // The part itself, and then each node on the way up around it, holding only what leads to it.
  let held = shorten(way[way.length - 1] as Json);
  for (let depth = part.length - 1; depth >= 0; depth--) {
    const above = way[depth] as Json;
    if (Array.isArray(above)) {
      held = [held];
      continue;
    }
    const group = above as JsonGroup;
    const step = nameOf(part[depth] as string);
    const around: { [name: string]: Json } = {};
    const mark = memberOf(group, MARK);
    if (mark !== undefined) put(around, MARK, mark);
    // A row on the way keeps its `id`, which is its name in its list.
    const id = depth > 0 && Array.isArray(way[depth - 1]) ? memberOf(group, 'id') : undefined;
    if (id !== undefined && step !== 'id') put(around, 'id', id);
    put(around, step, held);
    held = around;
  }
  return { ok: true, value: { tree: held as JsonGroup, cut } };
}

/** What an answer says of a view: the part that was asked for, and the lists that were shortened, where any was. */
export function viewed(of: ViewOf, made: View): Viewed {
  return { ...(of.part === undefined ? {} : { part: of.part }), ...(made.cut.length === 0 ? {} : { cut: made.cut }) };
}
