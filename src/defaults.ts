/**
 * What a function's own text says of its first parameter, read while the program runs: the properties it takes apart,
 * and the default of each, where it is a literal. It needs no generator and no TypeScript: a function's text is
 * JavaScript's (`fn.toString()`), and Node's TypeScript leaves its types as spaces.
 *
 *     ({step = 1}) => …           step: a number, 1 where it is left out
 *     ({userName = ''}) => …      userName: a string
 *     ({name, quantity = 1}) => … name: not known, and needed; quantity: a number
 *
 * A default that is not a literal (`= today()`), or a parameter that is not taken apart, says nothing: where the text
 * cannot be read so, the answer is undefined.
 */
import type { Json, JsonGroup } from './types.ts';

/**
 * Each property of the first parameter: whether it has a default (`given`), and the default's value where it is a
 * literal (`literal`).
 */
export type Taken = ReadonlyMap<string, { readonly given: boolean; readonly literal: boolean; readonly value?: Json }>;

/** The text between the brackets that match the one at `start`, or undefined. Strings and comments are passed over. */
function inside(text: string, start: number): string | undefined {
  const open = text[start];
  const close = open === '(' ? ')' : open === '{' ? '}' : ']';
  let depth = 0;
  for (let at = start; at < text.length; at++) {
    const char = text[at] as string;
    if (char === '"' || char === '\'' || char === '`') {
      at = endOfString(text, at);
      continue;
    }
    if (char === '/' && text[at + 1] === '*') {
      at = text.indexOf('*/', at + 2) + 1;
      if (at === 0) return undefined;
      continue;
    }
    if (char === '/' && text[at + 1] === '/') {
      at = text.indexOf('\n', at);
      if (at < 0) return undefined;
      continue;
    }
    if (char === '(' || char === '{' || char === '[') depth++;
    else if (char === ')' || char === '}' || char === ']') {
      depth--;
      if (depth === 0) return char === close ? text.slice(start + 1, at) : undefined;
    }
  }
  return undefined;
}

function endOfString(text: string, start: number): number {
  const quote = text[start];
  for (let at = start + 1; at < text.length; at++) {
    if (text[at] === '\\') at++;
    else if (text[at] === quote) return at;
  }
  return text.length;
}

/** Text with its comments taken out, strings left as they are. */
function uncommented(text: string): string {
  let out = '';
  for (let at = 0; at < text.length; at++) {
    const char = text[at] as string;
    if (char === '"' || char === '\'' || char === '`') {
      const end = endOfString(text, at);
      out += text.slice(at, end + 1);
      at = end;
    } else if (char === '/' && text[at + 1] === '*') {
      const end = text.indexOf('*/', at + 2);
      at = end < 0 ? text.length : end + 1;
      out += ' ';
    } else if (char === '/' && text[at + 1] === '/') {
      const end = text.indexOf('\n', at);
      at = end < 0 ? text.length : end;
      out += ' ';
    } else out += char;
  }
  return out;
}

/** Parts of a list at its top level, split at commas. */
function parts(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at++) {
    const char = text[at] as string;
    if (char === '"' || char === '\'' || char === '`') at = endOfString(text, at);
    else if (char === '(' || char === '{' || char === '[') depth++;
    else if (char === ')' || char === '}' || char === ']') depth--;
    else if (char === ',' && depth === 0) {
      found.push(text.slice(from, at));
      from = at + 1;
    }
  }
  found.push(text.slice(from));
  return found.map(each => each.trim()).filter(each => each !== '');
}

/** A literal's value, or undefined where the text is no literal this reads. */
function literal(text: string): { value: Json } | undefined {
  const t = text.trim();
  if (t === 'true') return { value: true };
  if (t === 'false') return { value: false };
  if (t === 'null') return { value: null };
  if (t === '[]') return { value: [] };
  if (t === '{}') return { value: {} };
  if (/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return { value: Number(t) };
  const quote = t[0];
  if ((quote === '"' || quote === '\'' || quote === '`') && t.length >= 2 && t[t.length - 1] === quote && endOfString(t, 0) === t.length - 1) {
    if (quote === '`' && t.includes('${')) return undefined;
    const body = t.slice(1, -1);
    try {
      return { value: JSON.parse(`"${body.replace(/\\'/g, '\'').replace(/\\`/g, '`').replace(/(?<!\\)"/g, '\\"')}"`) as string };
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** What the text of `fn` says of its first parameter, where it takes it apart as an object. */
export function takenOf(fn: Function): Taken | undefined {
  const text = Function.prototype.toString.call(fn);
  // The parameters: what the first bracket holds, or a lone name before `=>`.
  const open = text.indexOf('(');
  const arrow = text.indexOf('=>');
  if (open < 0 || (arrow >= 0 && arrow < open)) return undefined;
  const list = inside(text, open);
  if (list === undefined) return undefined;
  const first = parts(uncommented(list))[0];
  if (first === undefined || !first.startsWith('{')) return undefined;
  const pattern = inside(first, 0);
  if (pattern === undefined) return undefined;
  const taken = new Map<string, { given: boolean; literal: boolean; value?: Json }>();
  for (const part of parts(pattern)) {
    if (part.startsWith('...')) continue;
    const match = /^([A-Za-z_$][\w$]*|"[^"]*"|'[^']*')\s*(?::\s*([^=]*?))?\s*(?:=\s*([^]*))?$/.exec(part);
    if (match === null) return undefined;
    const name = (match[1] as string).replace(/^["']|["']$/g, '');
    // `key: {…}` takes a property apart in turn: it is taken, and what is in it is not read.
    if (match[2] !== undefined && /^[[{]/.test(match[2].trim())) {
      taken.set(name, { given: false, literal: false });
      continue;
    }
    if (match[3] === undefined) {
      taken.set(name, { given: false, literal: false });
      continue;
    }
    const value = literal(match[3]);
    taken.set(name, value === undefined ? { given: true, literal: false } : { given: true, literal: true, value: value.value });
  }
  return taken;
}

const typeOf = (value: Json): JsonGroup =>
  value === null ? { type: 'null' }
  : Array.isArray(value) ? { type: 'array' }
  : typeof value === 'object' ? { type: 'object' }
  : typeof value === 'number' ? { type: 'number' }
  : { type: typeof value };

/**
 * The input schema a function's defaults say: a property with a default may be left out, and is of the default's type
 * where the default is a literal; one without a default is needed. Undefined where the text does not take an object
 * apart.
 */
export function inputOf(fn: Function): JsonGroup | undefined {
  const taken = takenOf(fn);
  if (taken === undefined) return undefined;
  const properties: { [name: string]: JsonGroup } = {};
  const required: string[] = [];
  for (const [name, { given, literal: known, value }] of taken) {
    properties[name] = known ? { ...typeOf(value as Json), default: value as Json } : {};
    if (!given) required.push(name);
  }
  return { type: 'object', properties, ...(required.length === 0 ? {} : { required }) };
}

/**
 * Whether a handler's defaults make its whole context, so that it can be run with an empty one: every property it takes
 * apart has a default. The names that have none, where some do not.
 */
export function contextFromDefaults(fn: Function): { readonly ok: true } | { readonly ok: false; readonly missing: readonly string[] } | undefined {
  const taken = takenOf(fn);
  if (taken === undefined) return undefined;
  const missing = [...taken].filter(([, { given }]) => !given).map(([name]) => name);
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}
