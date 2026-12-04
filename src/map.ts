/**
 * An app's map (bindings/http.md section 8): the scenes it can show, each by its address's template, with what each
 * holds and offers, declared ahead of any request. It is optional. A reader that knows Libretto needs none: it reads
 * each scene's tree as it comes. A program that knows nothing of Libretto is given, from the map, a plain web API
 * and an OpenAPI document (`openapi.ts`).
 *
 * The map says what a scene can ever hold and offer, and the tree what it holds and offers now. `fitsMap` checks the
 * second against the first, so that a map cannot drift from the app it describes.
 */
import { MARK, memberOf } from './apply.ts';
import { get, isList, isObject, keyOf, keysOf, partName } from './json.ts';
import type { Json, JsonGroup, Path } from './types.ts';

/** An action as the map declares it: what an action of the tree says of itself, but whether it is off. */
export type MappedAction = {
  readonly title?: string;
  readonly description?: string;
  readonly input?: JsonGroup;
  readonly output?: JsonGroup | boolean;
  readonly effect?: 'read' | 'destroy';
};

/** A scene as the map declares it. */
export type MappedScene = {
  readonly title?: string;
  readonly description?: string;
  /** The schema of each `{name}` of the template. A string where none is given. */
  readonly params?: { readonly [name: string]: JsonGroup };
  /** The query it takes, each by its schema. */
  readonly query?: { readonly [name: string]: JsonGroup };
  /** The scene's state in its plain form (`plainOf`): a JSON Schema. */
  readonly state?: JsonGroup;
  /** Its actions, each by its path with `[]` where a row's `id` is: `pay`, `items[].remove`, `desk.say`. */
  readonly actions?: { readonly [key: string]: MappedAction };
};

/** An app's map: its scenes by their templates, such as `/orders/{number}`. */
export type AppMap = {
  readonly title?: string;
  readonly description?: string;
  readonly scenes: { readonly [template: string]: MappedScene };
};

/** The schema of a link in the plain form, for a map's state. */
export const LINK: JsonGroup = {
  type: 'object',
  properties: { href: { type: 'string', format: 'uri-reference', description: 'Where it leads: another address of this app.' } },
  required: ['href'],
};

/**
 * A tree in its plain form, for a program that knows nothing of Libretto: every action left out, every mark left
 * out, a key that was escaped given back as it is, and a link's `to` written `href`.
 */
export function plainOf(node: Json): Json {
  if (isList(node)) return node.map(plainOf);
  if (!isObject(node)) return node;
  const link = partName(node) === 'link';
  const plain: { [key: string]: Json } = {};
  for (const name of Object.keys(node)) {
    if (name === MARK) continue;
    const member = node[name] as Json;
    if (isObject(member) && memberOf(member, MARK) === 'action') continue;
    const key = keyOf(name);
    plain[link && key === 'to' ? 'href' : key] = plainOf(member);
  }
  return plain;
}

/** The values of a template's `{names}` in a path, or undefined where the path is not one of the template's. */
export function matchPath(template: string, path: string): { [name: string]: string } | undefined {
  const want = template.split('/');
  const have = path.split('/');
  if (want.length !== have.length) return undefined;
  const params: { [name: string]: string } = {};
  for (let index = 0; index < want.length; index++) {
    const part = want[index] as string;
    const given = have[index] as string;
    if (/^\{\w+\}$/.test(part)) {
      if (given === '') return undefined;
      try {
        params[part.slice(1, -1)] = decodeURIComponent(given);
      } catch {
        return undefined;
      }
    } else if (part !== given) return undefined;
  }
  return params;
}

/** An address made from a template and its values. */
export const fillTemplate = (template: string, params: { readonly [name: string]: string }): string =>
  template.replace(/\{(\w+)\}/g, (_whole, name: string) => encodeURIComponent(params[name] ?? ''));

/** An action's key's steps: `items[].remove` as `items`, a row, `remove`. */
export const stepsOfKey = (key: string): Array<string | null> => key.split('.').flatMap(part => part.endsWith('[]') ? [part.slice(0, -2), null] : [part]);

/** An action's key from its path in a tree: the rows' `id`s put back as `[]`. */
export function keyOfPath(tree: JsonGroup, path: Path): string {
  const parts: string[] = [];
  let node: Json | undefined = tree;
  for (const step of path) {
    if (isList(node)) {
      parts[parts.length - 1] += '[]';
      node = node.find(item => isObject(item) && get(item, 'id') === step);
    } else {
      parts.push(String(step));
      node = isObject(node) ? get(node, String(step)) : undefined;
    }
  }
  return parts.join('.');
}

/** The scene of the map an address is one of, with its template's values. */
export function sceneOf(map: AppMap, address: string): { readonly template: string; readonly scene: MappedScene; readonly params: { [name: string]: string } } | undefined {
  const path = address.split('?')[0] as string;
  for (const [template, scene] of Object.entries(map.scenes)) {
    const params = matchPath(template, path);
    if (params !== undefined) return { template, scene, params };
  }
  return undefined;
}

/** Every action of a tree with its path, rows named by `id`. */
function actionsOf(tree: JsonGroup): Array<{ path: string[]; action: JsonGroup }> {
  const found: Array<{ path: string[]; action: JsonGroup }> = [];
  const visit = (node: Json | undefined, path: string[]): void => {
    if (isList(node)) {
      for (const item of node) if (isObject(item) && typeof get(item, 'id') === 'string') visit(item, [...path, get(item, 'id') as string]);
      return;
    }
    if (!isObject(node)) return;
    if (memberOf(node, MARK) === 'action') {
      found.push({ path, action: node });
      return;
    }
    for (const key of keysOf(node)) visit(get(node, key), [...path, key]);
  };
  visit(tree, []);
  return found;
}

/**
 * Where a scene's tree departs from the map, each as a sentence: a scene at an address the map has no template for,
 * and an action the map does not declare, or declares with another `input`, `output` or `effect`. An empty list
 * says that the tree fits what the map says of actions; the state's schema is not checked here.
 */
export function fitsMap(map: AppMap, address: string, tree: JsonGroup): string[] {
  const found = sceneOf(map, address);
  if (found === undefined) return [`The map has no scene whose template ${address} fits.`];
  const declared = found.scene.actions ?? {};
  const failures: string[] = [];
  const same = (a: Json | undefined, b: Json | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const { path, action } of actionsOf(tree)) {
    const key = keyOfPath(tree, path);
    const mapped = declared[key];
    if (mapped === undefined) {
      failures.push(`At ${address}, the action ${key} is not in the map's scene ${found.template}.`);
      continue;
    }
    for (const field of ['input', 'output', 'effect'] as const) {
      if (!same(get(action, field), mapped[field] as Json | undefined)) failures.push(`At ${address}, the action ${key} says another ${field} than the map does.`);
    }
  }
  return failures;
}
