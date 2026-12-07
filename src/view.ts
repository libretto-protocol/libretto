/**
 * A view (spec 6.6): a scene's tree with parts left out, for a reader that cannot take the whole scene.
 *
 * With `part`, every group or named part on the way down holds only the member that leads on, and every list of rows
 * on the way holds only the row that leads on; a node keeps its own fields. With `last`, every list of rows that is
 * longer holds only its last rows. A view is still a tree of the written form: a path in it is the path the node has
 * in the scene, so a difference between two views is made and applied as any other.
 *
 * What a view shares with the tree it was made from is the same object, and neither is written to.
 */
import { MARK, isOwnMember, markOf, memberOf, put, stepInto } from './apply.ts';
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

/** Whether a list's items are rows (spec 3.4): every item a group or a named part with an `id` no other item has. */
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

/** An object like this one, one member set anew, in the same order: a plain object keeps a member's place when it is set again. */
function withMember(object: JsonGroup, name: string, value: Json): JsonGroup {
  const made: { [name: string]: Json } = {};
  for (const each of Object.keys(object)) put(made, each, object[each] as Json);
  put(made, name, value);
  return made;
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

  /** A list's items, shortened where they are rows and more than `last`: the same array where nothing in it was. */
  const shortList = (items: readonly Json[]): Json[] => {
    const rows = isRows(items);
    let from = 0;
    if (rows && last !== undefined && items.length > last) {
      cut.push({ path: [...trail], count: items.length });
      from = items.length - last;
    }
    let made: Json[] | undefined = from > 0 ? [] : undefined;
    for (let index = from; index < items.length; index++) {
      const item = items[index] as Json;
      trail.push(rows ? memberOf(item as JsonGroup, 'id') as string : index);
      const short = shorten(item);
      trail.pop();
      if (short !== item && made === undefined) made = items.slice(0, index);
      if (made !== undefined) made.push(short);
    }
    return made ?? items as Json[];
  };

  /** A node with its long lists of rows shortened: the same object where nothing under it was. */
  const shorten = (node: Json): Json => {
    if (last === undefined || node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return shortList(node);
    return shortNode(node as JsonGroup);
  };

  /** A node that is no list of data: its own lists, or those of what it holds, shortened. */
  const shortNode = (node: JsonGroup): Json => {
    const mark = markOf(node);
    if (mark === undefined || mark === 'action' || mark === 'value' || mark === 'data') return node;
    if (mark === 'list') {
      const items = memberOf(node, 'items');
      if (!Array.isArray(items)) return node;
      const short = shortList(items);
      return short === items ? node : withMember(node, 'items', short);
    }
    // A group's members, or a part's members that hold nodes or lists.
    const holder = mark === 'group' ? memberOf(node, 'members') : node;
    if (!isObject(holder)) return node;
    let made: JsonGroup | undefined;
    for (const name of Object.keys(holder)) {
      if (name === MARK) continue;
      const member = holder[name] as Json;
      if (mark !== 'group' && isOwnMember(mark, name) && markOf(member) === undefined && !Array.isArray(member)) continue;
      trail.push(mark !== 'group' && isOwnMember(mark, name) ? `$${name}` : name);
      const short = shorten(member);
      trail.pop();
      if (short !== member) made = withMember(made ?? holder, name, short);
    }
    if (made === undefined) return node;
    return mark === 'group' ? withMember(node, 'members', made) : made;
  };

  // Down the part: each node on the way, the scene's top first.
  const way: Json[] = [tree];
  for (const step of part) {
    const here = way[way.length - 1] as Json;
    const mark = markOf(here);
    const next = mark === 'action' || mark === 'value' || mark === 'data' ? undefined : stepInto(here, step);
    if (next === undefined) return { ok: false, sentence: `Nothing is at ${JSON.stringify(part)} now.` };
    way.push(next);
    trail.push(step);
  }

  // The part itself, and then each node on the way up around it, holding only what leads to it and its own fields.
  let held = shorten(way[way.length - 1] as Json);
  for (let depth = part.length - 1; depth >= 0; depth--) {
    const above = way[depth] as Json;
    const step = part[depth] as string;
    if (Array.isArray(above)) {
      held = [held];
      continue;
    }
    const node = above as JsonGroup;
    const mark = markOf(node);
    const around: { [name: string]: Json } = {};
    if (mark === 'group' || mark === 'list') {
      // A group and a list keep their own fields, and hold only the member or the row that leads on.
      for (const name of Object.keys(node)) {
        if (name === 'members') put(around, 'members', { [step]: held });
        else if (name === 'items') put(around, 'items', [held]);
        else put(around, name, node[name] as Json);
      }
    } else {
      // A named part keeps its name and its `id`, and holds only the member that leads on.
      if (mark !== undefined) put(around, MARK, mark);
      const id = memberOf(node, 'id');
      const name = step.charCodeAt(0) === 36 ? step.slice(1) : step;
      if (id !== undefined && name !== 'id') put(around, 'id', id);
      put(around, name, held);
    }
    held = around;
  }
  return { ok: true, value: { tree: held as JsonGroup, cut } };
}

/** What an answer says of a view: the part that was asked for, and the lists that were shortened, where any was. */
export function viewed(of: ViewOf, made: View): Viewed {
  return { ...(of.part === undefined ? {} : { part: of.part }), ...(made.cut.length === 0 ? {} : { cut: made.cut }) };
}
