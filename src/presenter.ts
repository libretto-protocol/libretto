import { get, isList, isObject, keysOf } from './json.ts';
import type { Json } from './types.ts';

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
