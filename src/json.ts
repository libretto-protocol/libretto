/**
 * A tree in the written form (spec section 4): looking at what a value of it is, and reading and writing its text.
 *
 * The engine's own `JSON.parse` and `JSON.stringify` are the reader and the writer. A plain object keeps the order of
 * its members except for the place of a key that reads as a whole number, and spec 3.3 gives that place no meaning.
 */
import { FIELDS, MARK, entriesOf, groupOf, isKind, isOwnMember, markOf, memberOf, rowAt, stepInto, wellFormed } from './apply.ts';
import type { Json, JsonGroup, JsonList, Path, Result } from './types.ts';

export { FIELDS, MARK, entriesOf, groupOf, markOf, memberOf, rowAt, stepInto, wellFormed };

export const isList = (value: unknown): value is JsonList => Array.isArray(value);
/** Whether a value is a JSON object: a group, a named part or an action. */
export const isObject = (value: unknown): value is JsonGroup => value !== null && typeof value === 'object' && !Array.isArray(value);


/** How a sentence about a tree says where: it names the path. */
export const where = (path: Path): string => path.length === 0 ? 'At the top: ' : `At ${JSON.stringify(path)}: `;

/** A JSON object's member names as they are written, in order. */
export function namesOf(object: JsonGroup): string[] {
  return Object.keys(object);
}

/** Why a value cannot be a known field of an action, or undefined where it can. */
export function fieldProblem(field: string, value: unknown): string | undefined {
  switch (field) {
    case 'title': case 'description': case 'effect': case 'off':
      return typeof value === 'string' ? undefined : `An action's \`${field}\` is a string.`;
    case 'input':
      return isObject(value) ? undefined : 'An action\'s `input` is a JSON Schema whose top level is an object schema.';
    case 'output':
      return isObject(value) || typeof value === 'boolean' ? undefined : 'An action\'s `output` is a JSON Schema.';
    default:
      return undefined;
  }
}

/** What kind of node a value of the written form is (spec 3.1): `data` for JSON that is no node. */
export type Kind = 'value' | 'group' | 'list' | 'action' | 'part' | 'data';

/** The kind of a node, or `data` for anything that is no node. */
export function kindOf(node: Json | undefined): Kind {
  const mark = markOf(node);
  if (mark === undefined) return 'data';
  if (mark === 'action' || mark === 'value' || mark === 'group' || mark === 'list') return mark;
  return 'part';
}

/** The names of an object's members, in order, the mark left out: a part's members, a record's, or a group's `members`. */
export function keysOf(object: JsonGroup): string[] {
  const keys: string[] = [];
  for (const name of namesOf(object)) if (name !== MARK) keys.push(name);
  return keys;
}

/** What an object holds under a name, or undefined. */
export function get(object: JsonGroup, name: string): Json | undefined {
  return memberOf(object, name);
}

/** A group's members, or an empty object where it has none. */
export function membersOf(group: Json | undefined): JsonGroup {
  const members = isObject(group) ? memberOf(group, 'members') : undefined;
  return isObject(members) ? members : {};
}

/** A list's items, or none. */
export function itemsOf(list: Json | undefined): Json[] {
  const items = isObject(list) ? memberOf(list, 'items') : undefined;
  return isList(items) ? items as Json[] : [];
}

/** The step that names a member of a node or a record (spec 3.8): `$` and its name where the protocol defines it. */
export function stepOf(node: Json | undefined, name: string): string {
  const mark = markOf(node);
  return isKind(mark) || (isObject(node) && isOwnMember(mark, name)) ? `$${name}` : name;
}

/** The name of a named part, or undefined for anything else. */
export function partName(node: Json | undefined): string | undefined {
  const mark = markOf(node);
  return mark !== undefined && !isKind(mark) ? mark : undefined;
}

/** Whether two values of the written form are alike all through, an object's members in the same order. */
export function same(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const listA = isList(a);
  const listB = isList(b);
  if (listA || listB) {
    if (!listA || !listB || a.length !== b.length) return false;
    for (let index = 0; index < a.length; index++) if (!same(a[index] as Json, b[index] as Json)) return false;
    return true;
  }
  const namesA = Object.keys(a);
  const namesB = Object.keys(b);
  if (namesA.length !== namesB.length) return false;
  for (let index = 0; index < namesA.length; index++) {
    const name = namesA[index] as string;
    if (name !== namesB[index] || !same((a as JsonGroup)[name] as Json, (b as JsonGroup)[name] as Json)) return false;
  }
  return true;
}

/** A JSON value's identity for schema choices, independent of object key order. */
export function jsonValueKey(value: Json): string {
  return JSON.stringify(value, (_key, member: Json) => isObject(member)
    ? Object.fromEntries(Object.keys(member).sort().map(name => [name, member[name]])) : member);
}

/** Reads JSON text into the written form. Text that is not JSON is answered with a sentence. */
export function readJson(text: string): Result<Json> {
  try {
    return { ok: true, value: JSON.parse(text) as Json };
  } catch (error) {
    if (error instanceof SyntaxError) return { ok: false, sentence: `The text is not JSON. ${error.message}` };
    throw error;
  }
}

/** Writes a value of the written form as JSON text. */
export function writeJson(value: Json): string {
  return JSON.stringify(value);
}

/**
 * JSON text laid out for a person to read: an object or a list that fits the width stays on one line, and one that
 * does not gets a line for each of its members. Order is kept. For a log or an example, not for sending.
 */
export function pretty(text: string, width = 100): string {
  const read = readJson(text);
  if (!read.ok) return text;
  const flat = (value: Json): string => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (isList(value)) return value.length === 0 ? '[]' : `[${value.map(flat).join(', ')}]`;
    const entries = entriesOf(value);
    return entries.length === 0 ? '{}' : `{ ${entries.map(([name, member]) => `${JSON.stringify(name)}: ${flat(member)}`).join(', ')} }`;
  };
  const laid = (value: Json, indent: string, lead: number): string => {
    const line = flat(value);
    if (value === null || typeof value !== 'object' || indent.length + lead + line.length <= width) return line;
    const inner = `${indent}  `;
    if (isList(value)) return `[\n${value.map(item => `${inner}${laid(item, inner, 0)}`).join(',\n')}\n${indent}]`;
    return `{\n${entriesOf(value).map(([name, member]) => { const key = `${JSON.stringify(name)}: `; return `${inner}${key}${laid(member, inner, key.length)}`; }).join(',\n')}\n${indent}}`;
  };
  return laid(read.value, '', 0);
}
