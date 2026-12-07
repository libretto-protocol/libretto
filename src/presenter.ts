import { get, isList, isObject, keysOf, partName } from './json.ts';
import type { Words } from './build.ts';
import type { Json } from './types.ts';

export type { Words };

/** The parts that give a value, a group or a list words of its own (spec 7.7), each with the member that holds it. */
const HOLDS: ReadonlyMap<string, string> = new Map([['value', 'value'], ['group', 'members'], ['list', 'items']]);

/**
 * A node out of the part that gives it words (spec 7.7): the value, group or list it holds, the step to it, and its
 * words. Any other node is itself, with no step and no words.
 */
export function unworded(node: Json): { readonly node: Json; readonly step?: string; readonly words?: Words } {
  const step = HOLDS.get(partName(node) ?? '');
  if (step === undefined || !isObject(node)) return { node };
  const words = Object.fromEntries(['title', 'description', 'format']
    .filter(word => typeof node[word] === 'string').map(word => [word, node[word] as string]));
  return { node: get(node, step) ?? null, step, words };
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
