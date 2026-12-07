/**
 * The form a server builds a tree in, and the way between it and the written form.
 *
 * Where a tree is built, an action and a named part are objects of their own kind (`Action`, `Named`), which no data
 * can pass for: an app's own value that happens to hold a key `$` is data, and is written with its escape. A group is
 * a plain object whose keys are the app's own, with no escape, and a list is an array. A server can attach something
 * of its own to an action, such as what runs it. What is attached is never written.
 *
 * A plain object gives its keys in JavaScript's order, which puts a key that reads as a whole number first. Spec 3.2
 * gives the place of such a key no meaning.
 */
import { addressOf, type AddressParams, type SceneAddress } from './addresses.ts';
import { FIELDS, MARK, groupOf, nameOf, put } from './apply.ts';
import { entriesOf, fieldProblem, isList, keyOf, memberOf, where, writeJson } from './json.ts';
import type { Json, JsonGroup, Path, Result, Step } from './types.ts';

/** An action's fields (spec 3.4). */
export interface ActionFields {
  /** Its words as a face shows them, for example on a button. */
  readonly title?: string | undefined;
  /** What the action does, as one sentence in the app's words. */
  readonly description?: string | undefined;
  /** The action's arguments: a JSON Schema whose top level is an object schema. Carried as it is. */
  readonly input?: JsonGroup | undefined;
  /** What the action returns when it is taken: a JSON Schema. Carried as it is. */
  readonly output?: JsonGroup | boolean | undefined;
  /** `read`: the action changes nothing. `destroy`: what it does cannot be undone. */
  readonly effect?: string | undefined;
  /** Why the action cannot be done now, as a sentence. */
  readonly off?: string | undefined;
  /** Fields this version of the protocol does not know, kept as they are (spec 3.4). */
  readonly more?: { readonly [field: string]: Json } | undefined;
}

const own = (object: object, name: string): boolean => Object.prototype.hasOwnProperty.call(object, name);

/** Something a seat can do (spec 3.4), with whatever a server attached to it. */
export class Action<Attached = unknown> {
  readonly title: string | undefined;
  readonly description: string | undefined;
  readonly input: JsonGroup | undefined;
  readonly output: JsonGroup | boolean | undefined;
  readonly effect: string | undefined;
  readonly off: string | undefined;
  readonly more: { readonly [field: string]: Json } | undefined;
  /** The server's own, never written: what runs the action, for one. */
  readonly attached: Attached | undefined;

  constructor(fields: ActionFields = {}, attached?: Attached) {
    for (const field of FIELDS) {
      const value = (fields as { readonly [field: string]: unknown })[field];
      const problem = value === undefined ? undefined : fieldProblem(field, value);
      if (problem !== undefined) throw new Error(problem);
    }
    if (fields.more !== undefined) for (const field of Object.keys(fields.more)) if (FIELDS.indexOf(field) >= 0 || field === MARK) throw new Error(`\`${field}\` is not a field to give under \`more\`.`);
    // A reader keeps an `effect` of a later version (spec 3.4); a writer of this version says one of these two.
    if (fields.effect !== undefined && fields.effect !== 'read' && fields.effect !== 'destroy') throw new Error('An action\'s `effect` is "read" or "destroy".');
    this.title = fields.title;
    this.description = fields.description;
    this.input = fields.input;
    this.output = fields.output;
    this.effect = fields.effect;
    this.off = fields.off;
    this.more = fields.more;
    this.attached = attached;
  }
}

/** A named part (spec 3.5): a group with a name that says what it is. */
export class Named {
  readonly name: string;
  readonly members: BuiltGroup;

  constructor(name: string, members: BuiltGroup) {
    if (name === 'action') throw new Error('A named part cannot be named "action": that mark is an action\'s.');
    this.name = name;
    this.members = members;
  }
}

/**
 * A value handed over in the written form, to be written as it is with no look at its keys. The caller knows that it
 * holds no key starting with `$` and nothing but data, so the engine's own writer writes it at its own speed.
 */
export class Raw {
  readonly json: Json;

  constructor(json: Json) {
    this.json = json;
  }
}

/** A node's words (spec 3.7): its title and description, and a value's format, each optional. */
export type Words = { readonly title?: string; readonly description?: string; readonly format?: string };

/** The words given to a part, each a string, or undefined where none is given. */
function wordsGiven(whose: string, words: object, allowed: readonly string[]): { [word: string]: string } | undefined {
  const kept: { [word: string]: string } = {};
  for (const [word, text] of Object.entries(words)) {
    if (!allowed.includes(word)) throw new Error(`${whose} words are its ${allowed.join(', ').replace(/, (\w+)$/, ' and $1')}, not "${word}".`);
    if (text === undefined) continue;
    if (typeof text !== 'string') throw new Error(`${whose} ${word} is a string.`);
    kept[word] = text;
  }
  return Object.keys(kept).length === 0 ? undefined : kept;
}

const isPlain = (value: unknown): boolean => {
  const proto = value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.getPrototypeOf(value) : undefined;
  return proto === Object.prototype || proto === null;
};

/** A group where a tree is built: a plain object. A member that is undefined is left out. */
export interface BuiltObject { readonly [key: string]: Built | undefined }
export type BuiltGroup = BuiltObject;
/** A node of a tree as a server builds it. */
export type Built = null | boolean | number | string | readonly Built[] | BuiltGroup | Action | Named | Raw;

/** An action: what doing it does first, then its fields, all of which may be left out. */
export const action = <Attached = unknown>(attached: Attached, fields: ActionFields = {}): Action<Attached> => new Action(fields, attached);
export const part = (name: string, members: BuiltGroup): Named => new Named(name, members);
export const raw = (json: Json): Raw => new Raw(json);

/**
 * A value with words of its own (spec 7.7): `value(3800, {title: 'Total', format: 'money'})`. Given no words, it is
 * the value as it is, as a value with none is written.
 */
export function value(held: null | boolean | number | string, words: Words = {}): Built {
  if (held !== null && typeof held !== 'boolean' && typeof held !== 'number' && typeof held !== 'string') throw new Error('A value is null, a boolean, a number or a string: a group with words is group(), and a list list().');
  const said = wordsGiven('A value\'s', words, ['title', 'description', 'format']);
  return said === undefined ? held : new Named('value', { ...said, value: held });
}

/** A group with words of its own (spec 7.7): `group({total, pay}, {title: 'Your order'})`. Given none, the group itself. */
export function group(members: BuiltGroup, words: Omit<Words, 'format'> = {}): Built {
  if (!isPlain(members)) throw new Error('A group is a plain object of its members: not a list, an action or a named part.');
  const said = wordsGiven('A group\'s', words, ['title', 'description']);
  return said === undefined ? members : new Named('group', { ...said, members });
}

/** A list with words of its own (spec 7.7): `list(rows, {title: 'Orders'})`. Given none, the list itself. */
export function list(items: readonly Built[], words: Omit<Words, 'format'> = {}): Built {
  if (!Array.isArray(items)) throw new Error('A list is an array of its items.');
  const said = wordsGiven('A list\'s', words, ['title', 'description']);
  return said === undefined ? items : new Named('list', { ...said, items });
}

/** The parts this version defines (spec section 7), each with the members it always has. */
export const talk = (members: BuiltObject & { readonly lines: readonly Built[] }): Named => new Named('talk', members);
export const card = (members: BuiltObject & { readonly id: string; readonly summary: string }): Named => new Named('card', members);
export const field = (members: BuiltObject & { readonly value: Built; readonly set: Action; readonly title?: string; readonly description?: string }): Named => {
  for (const word of ['title', 'description'] as const) {
    if (members[word] !== undefined && typeof members[word] !== 'string') throw new Error(`A field's ${word} is a string.`);
  }
  return new Named('field', members);
};
export const image = (members: BuiltObject & { readonly description: string }): Named => new Named('image', members);

/** A sidebar keeps its value in view on one edge of the scene (spec 7.6). */
export const sidebar = (members: BuiltObject & { readonly value: Built; readonly beside?: boolean; readonly after?: boolean; readonly narrow?: boolean; readonly current?: string }): Named => {
  if (members.value === undefined) throw new Error('A sidebar needs a value.');
  for (const flag of ['beside', 'after', 'narrow'] as const) {
    if (members[flag] !== undefined && typeof members[flag] !== 'boolean') throw new Error(`A sidebar's ${flag} is a boolean.`);
  }
  if (members.current !== undefined && typeof members.current !== 'string') throw new Error("A sidebar's current row ID is a string.");
  return new Named('sidebar', members);
};

/** What a link says of itself (spec 7.5): its words as a face shows them, and where it leads, as a sentence. */
export type LinkFields = { readonly title?: string; readonly description?: string; readonly params?: AddressParams };

/** A link to a scene, or to an address, with its title and description where it has them. */
export const link = (to: string | SceneAddress, fields: LinkFields & BuiltObject = {}): Named => {
  for (const name of ['title', 'description'] as const) {
    if (fields[name] !== undefined && typeof fields[name] !== 'string') throw new Error(`A link's ${name} is a string.`);
  }
  const { params, to: _to, ...members } = fields;
  if (typeof to === 'string' && params !== undefined) throw new Error('Give a scene to a link with address parameters.');
  return new Named('link', { to: typeof to === 'string' ? to : addressOf(to, params), ...members });
};

function actionJson(built: Action): JsonGroup {
  const entries: Array<[string, Json]> = [[MARK, 'action']];
  if (built.title !== undefined) entries.push(['title', built.title]);
  if (built.description !== undefined) entries.push(['description', built.description]);
  if (built.input !== undefined) entries.push(['input', built.input]);
  if (built.output !== undefined) entries.push(['output', built.output]);
  if (built.effect !== undefined) entries.push(['effect', built.effect]);
  if (built.off !== undefined) entries.push(['off', built.off]);
  if (built.more !== undefined) for (const name of Object.keys(built.more)) entries.push([nameOf(name), built.more[name] as Json]);
  return groupOf(entries);
}

function groupJson(group: BuiltGroup, name: string | undefined): JsonGroup {
  const out: { [name: string]: Json } = {};
  if (name !== undefined) out[MARK] = name;
  for (const key of Object.keys(group)) {
    const value = group[key];
    if (value !== undefined) put(out, nameOf(key), toJson(value));
  }
  return out;
}

/** A built tree in the written form (spec section 4): the mark first, an action's fields in their order, a key that starts with `$` escaped. */
export function toJson(built: Built): Json {
  if (built === null) return null;
  if (typeof built !== 'object') {
    if (typeof built === 'string' || typeof built === 'number' || typeof built === 'boolean') return built;
    throw new Error(`A tree cannot hold ${typeof built === 'undefined' ? 'undefined' : `a ${typeof built}`}.`);
  }
  if (built instanceof Raw) return built.json;
  if (isList(built)) return (built as readonly Built[]).map(toJson);
  if (built instanceof Action) return actionJson(built);
  if (built instanceof Named) return groupJson(built.members, built.name);
  return groupJson(built as BuiltGroup, undefined);
}

/**
 * A built tree as JSON text: `toJson` and then the engine's own writer. Writing the text in one pass of plain code
 * was measured at four times the cost of this (`measure/escape.ts`).
 */
export function write(built: Built): string {
  return writeJson(toJson(built));
}

/** Thrown inside `fromJson`, and turned into a sentence at its edge. */
class Unread extends Error {}

function actionFrom(json: JsonGroup, path: Step[]): Action {
  const fields: { [field: string]: unknown } = {};
  const more: { [field: string]: Json } = {};
  let others = false;
  for (const [name, value] of entriesOf(json)) {
    if (name === MARK) continue;
    const fieldName = keyOf(name);
    if (own(fields, fieldName) || own(more, fieldName)) throw new Unread(`${where(path)}The field ${JSON.stringify(fieldName)} is written twice.`);
    if (FIELDS.indexOf(fieldName) < 0) {
      put(more, fieldName, value);
      others = true;
      continue;
    }
    const problem = fieldProblem(fieldName, value);
    if (problem !== undefined) throw new Unread(`${where([...path, fieldName])}${problem}`);
    fields[fieldName] = value;
  }
  if (others) fields.more = more;
  return new Action(fields as ActionFields);
}

function builtFrom(json: Json, path: Step[]): Built {
  if (json === null || typeof json !== 'object') return json;
  if (isList(json)) {
    return json.map((item, index) => {
      path.push(index);
      const made = builtFrom(item, path);
      path.pop();
      return made;
    });
  }
  const mark = memberOf(json, MARK);
  if (mark !== undefined && typeof mark !== 'string') throw new Unread(`${where(path)}The member \`$\` says what an object is, and must be a string.`);
  if (mark === 'action') return actionFrom(json, path);
  const members: { [key: string]: Built } = {};
  for (const [name, member] of entriesOf(json)) {
    if (name === MARK) continue;
    const key = keyOf(name);
    if (own(members, key)) throw new Unread(`${where(path)}The key ${JSON.stringify(key)} occurs twice.`);
    path.push(key);
    Object.defineProperty(members, key, { value: builtFrom(member, path), writable: true, enumerable: true, configurable: true });
    path.pop();
  }
  return mark === undefined ? members : new Named(mark, members);
}

/**
 * A tree of the written form as a server would have built it: an `Action` for each action, a `Named` for each named
 * part, and every key with its `$` escape taken off. It fails, with a sentence that names the path, where a `$` is
 * not a string, where a key or a field occurs twice, and where a field of an action that this version knows is of
 * the wrong kind.
 */
export function fromJson(json: Json): Result<Built> {
  try {
    return { ok: true, value: builtFrom(json, []) };
  } catch (error) {
    if (error instanceof Unread) return { ok: false, sentence: error.message };
    throw error;
  }
}

function rowOf(list: readonly Built[], id: string): Built | undefined {
  let found: Built | undefined;
  for (const item of list) {
    const members = item instanceof Named ? item.members : item;
    if (members === null || typeof members !== 'object' || isList(members) || members instanceof Action || members instanceof Raw) continue;
    const itsId = own(members, 'id') ? (members as BuiltObject).id : undefined;
    if (itsId !== id) continue;
    if (found !== undefined) return undefined;
    found = item;
  }
  return found;
}

/** The action a path names in a built tree (spec 3.6), or undefined. An action's name holds strings only, a row named by its `id`. */
export function actionAt(tree: Built, path: Path): Action | undefined {
  let here: Built | undefined = tree;
  for (const step of path) {
    if (typeof step !== 'string') return undefined;
    if (here instanceof Named) here = here.members;
    if (here === null || here === undefined || typeof here !== 'object' || here instanceof Action || here instanceof Raw) return undefined;
    if (isList(here)) here = step === '' ? undefined : rowOf(here as readonly Built[], step);
    else here = own(here, step) ? (here as BuiltObject)[step] : undefined;
  }
  return here instanceof Action ? here : undefined;
}
