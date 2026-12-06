import { addressSteps, routesOf, splitAddress } from './addresses.ts';
import { nameOf } from './apply.ts';
import { get, isList, isObject, keysOf } from './json.ts';
import type { SceneShape } from './shape.ts';
import type { Json, JsonGroup, Path } from './types.ts';

/** What a value of the state says of itself (spec 3.7), as a scene's shape carries it. */
export type Words = { readonly title?: string; readonly description?: string; readonly format?: string };

function wordsIn(schema: Json | undefined): Words | undefined {
  if (!isObject(schema)) return undefined;
  const found = Object.fromEntries(['title', 'description', 'format']
    .filter(word => typeof schema[word] === 'string').map(word => [word, schema[word] as string]));
  return Object.keys(found).length === 0 ? undefined : found;
}

const memberSchema = (schema: JsonGroup, step: string): Json | undefined => {
  const properties = schema.properties;
  const name = nameOf(step);
  return isObject(properties) && Object.prototype.hasOwnProperty.call(properties, name) ? properties[name] : undefined;
};

/** Whether a schema in a shape is an action's or a link's, whose own words are not a value's. */
const isMarked = (schema: JsonGroup): boolean => {
  const mark = isObject(schema.properties) ? schema.properties.$ : undefined;
  return isObject(mark) && (mark.const === 'action' || mark.const === 'link');
};

/** The schema of the scene's tree at `address`, from the app's shapes, where it has one. */
export function shapeTreeAt(shapes: readonly SceneShape[], address: string): JsonGroup | undefined {
  const split = splitAddress(address);
  const steps = split === undefined ? undefined : addressSteps(split.path);
  return steps === undefined ? undefined : routesOf(shapes).match(steps, true)?.scene.tree;
}

/** The words a scene's shape gives the value at `path` (spec 3.7). A row is passed by its list's `items`. */
export function wordsAt(tree: JsonGroup | undefined, path: Path): Words | undefined {
  let here: Json | undefined = tree;
  for (const step of path) {
    if (!isObject(here)) return undefined;
    here = here.type === 'array' ? here.items : memberSchema(here, String(step));
  }
  return isObject(here) && isMarked(here) ? undefined : wordsIn(here);
}

/** Every value's words in a scene's shape, by key: `order.total`, and `items[].name` for a row's. */
export function wordsOf(tree: JsonGroup | undefined): { [key: string]: Words } {
  const found: { [key: string]: Words } = {};
  const walk = (schema: Json | undefined, key: string): void => {
    if (!isObject(schema) || isMarked(schema)) return;
    const words = key === '' ? undefined : wordsIn(schema);
    if (words !== undefined) found[key] = words;
    if (schema.type === 'array') return walk(schema.items, `${key}[]`);
    if (isObject(schema.properties)) {
      for (const name of Object.keys(schema.properties)) {
        if (name !== '$') walk(schema.properties[name], key === '' ? name : `${key}.${name}`);
      }
    }
  };
  walk(tree, '');
  return found;
}

export function linkLabel(key: string): string {
  return key
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(^|\s)(\p{Ll})/gu, word => word.toUpperCase());
}

export type Schema = { readonly [name: string]: Json };
export const schemaOf = (value: Json | undefined): Schema | undefined => isObject(value) ? value : undefined;

/** The arguments an action's input names, each with its schema, and whether it must be given. */
export function argumentsOf(input: Json | undefined): Array<{ name: string; schema: Schema; required: boolean }> {
  const schema = schemaOf(input);
  const properties = schemaOf(schema?.properties);
  if (properties === undefined) return [];
  const required = isList(schema?.required) ? schema.required : [];
  return Object.keys(properties).map(name => ({ name, schema: schemaOf(properties[name]) ?? {}, required: required.includes(name) }));
}

/** A sidebar row with only an ID and one action can show just its control. */
export function sidebarAction(row: Json): { key: string; node: Schema } | undefined {
  if (!isObject(row) || row.$ !== undefined || typeof row.id !== 'string') return;
  const keys = keysOf(row).filter(key => key !== 'id');
  const key = keys[0];
  if (keys.length !== 1 || key === undefined) return;
  const node = get(row, key);
  if (isObject(node) && node.$ === 'action') return { key, node };
}

/** A sidebar layout can show its sole keyed conversation directly, keeping its path. */
export function mainConversation(group: Schema): { key: string; item?: { id: string; node: Schema } } | undefined {
  const keys = keysOf(group);
  const main = keys.filter(key => {
    const member = get(group, key);
    return !isObject(member) || member.$ !== 'sidebar';
  });
  const key = main[0];
  if (main.length !== 1 || main.length === keys.length || key === undefined) return;
  const list = get(group, key);
  if (!isList(list)) return;
  if (!list.length) return { key };
  const node = list[0];
  if (list.length === 1 && isObject(node) && node.$ === 'talk' && typeof node.id === 'string' && typeof node.title === 'string') {
    return { key, item: { id: node.id, node } };
  }
}

export function currentSidebarRow(current: Json | undefined, row: Json): boolean {
  return typeof current === 'string' && isObject(row) && row.id === current;
}
