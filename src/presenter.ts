import { get, isList, isObject, itemsOf, keysOf, markOf, membersOf } from './json.ts';
import type { Words } from './build.ts';
import type { Json } from './types.ts';

export type { Words };

/** A node's own title, description and format, where it has them (spec 3.7). */
export function wordsOf(node: Json | undefined): Words {
  if (!isObject(node)) return {};
  return Object.fromEntries(['title', 'description', 'format']
    .filter(word => typeof node[word] === 'string').map(word => [word, node[word] as string]));
}

/** A value node's value, or null. */
export const valueOf = (node: Json | undefined): Json => isObject(node) && markOf(node) === 'value' ? node.value ?? null : null;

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

/** A sidebar row, a group with its `id` and one member that is an action or a link, can show just its control. */
export function sidebarControl(row: Json): { key: string; node: Schema } | undefined {
  if (markOf(row) !== 'group' || !isObject(row) || typeof row.id !== 'string') return;
  const members = membersOf(row);
  const keys = keysOf(members);
  const key = keys[0];
  if (keys.length !== 1 || key === undefined) return;
  const node = get(members, key);
  if (markOf(node) === 'action' || markOf(node) === 'link') return { key, node: node as Schema };
}

/** A sidebar layout can show its sole keyed conversation directly, keeping its path: a group's one list of one conversation. */
export function mainConversation(group: Schema): { key: string; item?: { id: string; node: Schema } } | undefined {
  const members = membersOf(group);
  const keys = keysOf(members);
  const main = keys.filter(key => markOf(get(members, key)) !== 'sidebar');
  const key = main[0];
  if (main.length !== 1 || main.length === keys.length || key === undefined) return;
  const list = get(members, key);
  if (markOf(list) !== 'list') return;
  const items = itemsOf(list);
  if (!items.length) return { key };
  const node = items[0];
  if (items.length === 1 && isObject(node) && node.$ === 'conversation' && typeof node.id === 'string' && typeof node.title === 'string') {
    return { key, item: { id: node.id, node } };
  }
}

export function currentSidebarRow(current: Json | undefined, row: Json): boolean {
  return typeof current === 'string' && isObject(row) && row.id === current;
}
