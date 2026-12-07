/**
 * Paths (spec 3.8) in a tree of the written form: finding what a path names, and listing a tree's actions with their
 * names. A path names nodes, not JSON members: a group's `members` and a list's `items` are never steps, and a step
 * that starts with `$` names a field the protocol defines.
 */
import { MARK, isOwnMember, markOf, memberOf, stepInto } from './apply.ts';
import { isList, isObject } from './json.ts';
import type { Json, JsonGroup, Path, Step } from './types.ts';

/**
 * What a path names, or undefined where it names nothing: a node, or where its last step starts with `$`, the
 * field's value as it is. An action, a value and data hold nothing a path goes into but their fields.
 */
export function at(tree: Json, path: Path): Json | undefined {
  let here: Json | undefined = tree;
  for (let depth = 0; depth < path.length; depth++) {
    const mark = markOf(here);
    if (mark === 'action' || mark === 'value' || mark === 'data') {
      if (depth < path.length - 1) return undefined;
    }
    here = stepInto(here, path[depth] as Step);
    if (here === undefined) return undefined;
  }
  return here;
}

/** The action a path names, or undefined. An action's name holds strings only, a row named by its `id`. */
export function actionAt(tree: Json, path: Path): JsonGroup | undefined {
  for (const step of path) if (typeof step !== 'string') return undefined;
  const found = at(tree, path);
  return markOf(found) === 'action' ? found as JsonGroup : undefined;
}

/**
 * What a node holds that a path goes into, each with its step: a group's members, a list's items (by `id` where the
 * list is a list of rows, else by position), a named part's members, and the items of a part's own list. An action,
 * a value and data hold none.
 */
export function children(node: Json | undefined): Array<[Step, Json]> {
  if (isList(node)) {
    const ids = rowIds(node);
    return node.map((item, index) => [ids === undefined ? index : ids[index] as string, item]);
  }
  if (!isObject(node)) return [];
  const mark = markOf(node);
  if (mark === 'group') {
    const members = memberOf(node, 'members');
    return isObject(members) ? Object.keys(members).map(key => [key, members[key] as Json]) : [];
  }
  if (mark === 'list') return children(memberOf(node, 'items'));
  if (mark === undefined || mark === 'action' || mark === 'value' || mark === 'data') return [];
  // A part's own members that hold nodes or lists, and the app's own, each a node.
  const found: Array<[Step, Json]> = [];
  for (const name of Object.keys(node)) {
    if (name === MARK) continue;
    const member = node[name] as Json;
    if (!isOwnMember(mark, name)) found.push([name, member]);
    else if (markOf(member) !== undefined || isList(member)) found.push([`$${name}`, member]);
  }
  return found;
}

/** The `id` of each item where every item has one no other has, or undefined: then the list is no list of rows. */
function rowIds(list: readonly Json[]): string[] | undefined {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!isObject(item) || memberOf(item, MARK) === 'action') return undefined;
    const id = memberOf(item, 'id');
    if (typeof id !== 'string' || id === '' || seen.has(id)) return undefined;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * Every action of a tree with its name, in the tree's order. An action in a list is named through its row's `id`,
 * so one in a list that is no list of rows cannot be named and is left out. A tree that fits spec section 3 has none
 * such.
 */
export function actions(tree: Json): Array<{ path: string[]; action: JsonGroup }> {
  const found: Array<{ path: string[]; action: JsonGroup }> = [];
  const trail: string[] = [];
  const visit = (node: Json): void => {
    if (markOf(node) === 'action') {
      found.push({ path: [...trail], action: node as JsonGroup });
      return;
    }
    for (const [step, child] of children(node)) {
      if (typeof step !== 'string') continue;
      trail.push(step);
      visit(child);
      trail.pop();
    }
  };
  visit(tree);
  return found;
}
