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

/** Data where a tree is built (spec 2): values, lists and groups, with no action and no named part at any depth. */
export type Data = null | boolean | number | string | Raw | readonly Data[] | { readonly [key: string]: Data | undefined };

/** What a value of the state says of itself (spec 3.7), each word optional. */
export type StateWords = { readonly title?: string; readonly description?: string; readonly format?: string };

const WORDS: readonly string[] = ['title', 'description', 'format'];

function checkData(value: unknown): void {
  if (value === null || value === undefined || value instanceof Raw || ['string', 'number', 'boolean'].includes(typeof value)) return;
  const proto = typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (Array.isArray(value)) for (const each of value) checkData(each);
  else if (proto === Object.prototype || proto === null) for (const each of Object.values(value as object)) checkData(each);
  else throw new Error('A state holds data: values, lists and groups, not an action, a link, a named part or a scene.');
}

/**
 * A value of the scene's state with words of its own: a title, a description and a format, each optional. Only the
 * value is written into the tree; the words go into the scene's shape (spec 3.7, 6.9). A plain value needs no `state`.
 */
export class State {
  readonly value: Data;
  readonly words: StateWords;

  constructor(value: Data, words: StateWords) {
    checkData(value);
    const kept: { [word: string]: string } = {};
    for (const [word, text] of Object.entries(words)) {
      if (!WORDS.includes(word)) throw new Error(`A state says its title, description and format, not "${word}".`);
      if (text === undefined) continue;
      if (typeof text !== 'string') throw new Error(`A state's ${word} is a string.`);
      kept[word] = text;
    }
    this.value = value;
    this.words = kept;
  }
}

/** A group where a tree is built: a plain object. A member that is undefined is left out. */
export interface BuiltObject { readonly [key: string]: Built | undefined }
export type BuiltGroup = BuiltObject;
/** A node of a tree as a server builds it. */
export type Built = null | boolean | number | string | readonly Built[] | BuiltGroup | Action | Named | Raw | State;

/** An action: what doing it does first, then its fields, all of which may be left out. */
export const action = <Attached = unknown>(attached: Attached, fields: ActionFields = {}): Action<Attached> => new Action(fields, attached);
export const part = (name: string, members: BuiltGroup): Named => new Named(name, members);
export const raw = (json: Json): Raw => new Raw(json);
/** A value of the state with its words: `state(3800, {title: 'Total', format: 'money'})`. */
export const state = (value: Data, words: StateWords = {}): State => new State(value, words);

/** The parts this version defines (spec section 7), each with the members it always has. */
export const talk = (members: BuiltObject & { readonly lines: readonly Built[] }): Named => new Named('talk', members);
export const card = (members: BuiltObject & { readonly id: string; readonly summary: string }): Named => new Named('card', members);
export const field = (members: BuiltObject & { readonly value: Built; readonly set: Action }): Named => new Named('field', members);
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
  if (built instanceof State) return toJson(built.value);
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
    if (here === null || here === undefined || typeof here !== 'object' || here instanceof Action || here instanceof Raw || here instanceof State) return undefined;
    if (isList(here)) here = step === '' ? undefined : rowOf(here as readonly Built[], step);
    else here = own(here, step) ? (here as BuiltObject)[step] : undefined;
  }
  return here instanceof Action ? here : undefined;
}
