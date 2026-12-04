/**
 * Paths (spec 3.6) in a tree of the written form: finding the node a path names, and listing a tree's actions with
 * their names. A step is the app's own key, field or `id` and is never escaped: the step `$ref` finds the member
 * that is written `$$ref`.
 */
import { MARK, memberOf, nameOf, rowAt } from './apply.ts';
import { isList, isObject, keyOf, namesOf } from './json.ts';
import type { Json, JsonGroup, Path } from './types.ts';

/**
 * What a path names, or undefined where it names nothing.
 *
 * At a group or a named part a string step is a key. At a list a number step is a position, and a string step is the
 * `id` of a row. At an action a string step is one of its fields and is the path's last step: what is found then is
 * the field's value as it is, not a node.
 */
export function at(tree: Json, path: Path): Json | undefined {
  let here: Json | undefined = tree;
  for (let depth = 0; depth < path.length; depth++) {
    const step = path[depth] as string | number;
    if (here === null || typeof here !== 'object') return undefined;
    if (isList(here)) {
      const index: number = typeof step === 'number' ? step : rowAt(here, step);
      here = Number.isInteger(index) && index >= 0 ? here[index] : undefined;
    } else {
      if (typeof step !== 'string') return undefined;
      if (depth < path.length - 1 && memberOf(here, MARK) === 'action') return undefined;
      here = memberOf(here, nameOf(step));
    }
    if (here === undefined) return undefined;
  }
  return here;
}

/** The action a path names, or undefined. An action's name holds strings only, a row named by its `id`. */
export function actionAt(tree: Json, path: Path): JsonGroup | undefined {
  for (const step of path) if (typeof step !== 'string') return undefined;
  const found = at(tree, path);
  return isObject(found) && memberOf(found, MARK) === 'action' ? found : undefined;
}

/**
 * Every action of a tree with its name, in the tree's order. An action in a list is named through its row's `id`,
 * so one in an item that is no row (no `id`, or an `id` another item has) cannot be named and is left out. A tree
 * that fits spec section 3 has none such.
 */
export function actions(tree: Json): Array<{ path: string[]; action: JsonGroup }> {
  const found: Array<{ path: string[]; action: JsonGroup }> = [];
  const trail: string[] = [];
  const visit = (node: Json): void => {
    if (node === null || typeof node !== 'object') return;
    if (isList(node)) {
      let counts: Map<string, number> | undefined;
      for (const item of node) {
        if (!isObject(item)) continue;
        const id = memberOf(item, 'id');
        if (typeof id !== 'string' || id === '' || memberOf(item, MARK) === 'action') continue;
        if (counts === undefined) {
          counts = new Map();
          for (const other of node) {
            const otherId = isObject(other) ? memberOf(other, 'id') : undefined;
            if (typeof otherId === 'string') counts.set(otherId, (counts.get(otherId) ?? 0) + 1);
          }
        }
        if (counts.get(id) !== 1) continue;
        trail.push(id);
        visit(item);
        trail.pop();
      }
      return;
    }
    if (memberOf(node, MARK) === 'action') {
      found.push({ path: [...trail], action: node });
      return;
    }
    for (const name of namesOf(node)) {
      if (name === MARK) continue;
      trail.push(keyOf(name));
      visit(memberOf(node, name) as Json);
      trail.pop();
    }
  };
  visit(tree);
  return found;
}
