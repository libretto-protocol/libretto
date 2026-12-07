/**
 * The form a server builds a tree in, and the way between it and the written form.
 *
 * Where a tree is built, an action and a named part are objects of their own kind (`Action`, `Named`). A value is a
 * plain value, a group a plain object and a list an array, written in their one form (spec 4.1); `value()`, `group()`
 * and `list()` give one a title, a description or a format of its own. A server can attach something of its own to
 * an action, such as what runs it. What is attached is never written.
 *
 * A plain object gives its keys in JavaScript's order, which puts a key that reads as a whole number first. Spec 3.3
 * gives the place of such a key no meaning.
 */
import { addressOf, type AddressParams, type SceneAddress } from './addresses.ts';
import { FIELDS, MARK, NODE_MEMBERS, fieldsOf, groupOf, put } from './apply.ts';
import { entriesOf, fieldProblem, isList, memberOf, where, writeJson } from './json.ts';
import type { Json, JsonGroup, Path, Result, Step } from './types.ts';

/** An action's fields (spec 3.5). */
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
  /** Fields this version of the protocol does not know, kept as they are (spec 3.5). */
  readonly more?: { readonly [field: string]: Json } | undefined;
}

const own = (object: object, name: string): boolean => Object.prototype.hasOwnProperty.call(object, name);

/** Something a seat can do (spec 3.5), with whatever a server attached to it. */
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
    // A reader keeps an `effect` of a later version (spec 3.5); a writer of this version says one of these two.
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

/** A named part (spec 3.6): a node with a name that says what it is. */
export class Named {
  readonly name: string;
  readonly members: BuiltGroup;

  constructor(name: string, members: BuiltGroup) {
    if (['action', 'value', 'group', 'list'].includes(name)) throw new Error(`A named part cannot be named "${name}": that mark is a node's own.`);
    this.name = name;
    this.members = members;
  }
}

/**
 * JSON a `data` part hands on as it is (spec 7.7): written with no look inside it, at the engine's own speed. An app
 * makes one with `data(json, {description})`, never on its own.
 */
export class Raw {
  readonly json: Json;

  constructor(json: Json) {
    this.json = json;
  }
}

/** A node's own title and description, and a value's format, each optional (spec 3.2 to 3.4). */
export type Words = { readonly title?: string; readonly description?: string; readonly format?: string };

/** The title and description given to a node, each a string, or undefined where none is given. */
function wordsGiven(whose: string, words: object, allowed: readonly string[]): { [word: string]: string } | undefined {
  const kept: { [word: string]: string } = {};
  for (const [word, text] of Object.entries(words)) {
    if (!allowed.includes(word)) throw new Error(`${whose} own fields are its ${allowed.join(', ').replace(/, (\w+)$/, ' and $1')}, not "${word}".`);
    if (text === undefined) continue;
    if (typeof text !== 'string') throw new Error(`${whose} ${word} is a string.`);
    kept[word] = text;
  }
  // Written in the order spec 4.1 gives, whatever order they were given in.
  const ordered = allowed.filter(word => kept[word] !== undefined);
  return ordered.length === 0 ? undefined : Object.fromEntries(ordered.map(word => [word, kept[word] as string]));
}

const isPlain = (value: unknown): boolean => {
  const proto = value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.getPrototypeOf(value) : undefined;
  return proto === Object.prototype || proto === null;
};

/**
 * A value, a group or a list with a title, a description or a format of its own (spec 3.2 to 3.4), as `value()`,
 * `group()` and `list()` make it. One without is a plain value, object or array.
 */
export class NodeWith {
  readonly kind: 'value' | 'group' | 'list';
  readonly held: Built;
  readonly words: { readonly [word: string]: string };

  constructor(kind: 'value' | 'group' | 'list', held: Built, words: { readonly [word: string]: string }) {
    this.kind = kind;
    this.held = held;
    this.words = words;
  }
}

/** A group where a tree is built: a plain object. A member that is undefined is left out. */
export interface BuiltObject { readonly [key: string]: Built | undefined }
export type BuiltGroup = BuiltObject;
/** A node of a tree as a server builds it. A plain value, object and array are a value, a group and a list. */
export type Built = null | boolean | number | string | readonly Built[] | BuiltGroup | Action | Named | NodeWith | Raw;

/** An action: what doing it does first, then its fields, all of which may be left out. */
export const action = <Attached = unknown>(attached: Attached, fields: ActionFields = {}): Action<Attached> => new Action(fields, attached);
export const part = (name: string, members: BuiltGroup): Named => new Named(name, members);

/**
 * A value with a title, a description or a format of its own (spec 3.2): `value(3800, {title: 'Total', format:
 * 'money'})`. Given none, it is the value itself, which is written alike.
 */
export function value(held: null | boolean | number | string, words: Words = {}): Built {
  if (held !== null && typeof held !== 'boolean' && typeof held !== 'number' && typeof held !== 'string') throw new Error('A value is null, a boolean, a number or a string: a group is group(), and a list list().');
  const said = wordsGiven('A value\'s', words, ['title', 'description', 'format']);
  return said === undefined ? held : new NodeWith('value', held, said);
}

/** A group with a title or a description of its own (spec 3.3): `group({total, pay}, {title: 'Your order'})`. */
export function group(members: BuiltGroup, words: Omit<Words, 'format'> = {}): Built {
  if (!isPlain(members)) throw new Error('A group is a plain object of its members: not a list, an action or a named part.');
  const said = wordsGiven('A group\'s', words, ['title', 'description']);
  return said === undefined ? members : new NodeWith('group', members, said);
}

/** A list with a title or a description of its own (spec 3.4): `list(rows, {title: 'Orders'})`. */
export function list(items: readonly Built[], words: Omit<Words, 'format'> = {}): Built {
  if (!Array.isArray(items)) throw new Error('A list is an array of its items.');
  const said = wordsGiven('A list\'s', words, ['title', 'description']);
  return said === undefined ? items : new NodeWith('list', items, said);
}

/**
 * JSON handed on as it is (spec 7.7): a chart's points, a map's shapes. The protocol does not read into it; a face that
 * cannot draw it shows its description. Written at the engine's own speed.
 */
export const data = (json: Json, words: { readonly title?: string; readonly description: string }): Named => {
  const said = wordsGiven('Data\'s', words, ['title', 'description']);
  if (said?.description === undefined) throw new Error('Data says what it is in a description, which a face that cannot draw it shows.');
  return new Named('data', { ...said, value: new Raw(json) });
};

/** The parts this version defines (spec section 7), each with the members it always has. */
export const talk = (members: BuiltObject & { readonly lines: readonly Built[]; readonly title?: string; readonly description?: string }): Named => new Named('talk', members);
export const card = (members: BuiltObject & { readonly id: string; readonly summary: string; readonly title?: string; readonly description?: string }): Named => new Named('card', members);
export const field = (members: BuiltObject & { readonly value: Built; readonly set: Action; readonly title?: string; readonly description?: string }): Named => {
  for (const word of ['title', 'description'] as const) {
    if (members[word] !== undefined && typeof members[word] !== 'string') throw new Error(`A field's ${word} is a string.`);
  }
  return new Named('field', members);
};
export const image = (members: BuiltObject & { readonly description: string; readonly title?: string; readonly src?: string }): Named => new Named('image', members);

/** A sidebar keeps its value in view on one edge of the scene (spec 7.6). */
export const sidebar = (members: BuiltObject & { readonly value: Built; readonly beside?: boolean; readonly after?: boolean; readonly narrow?: boolean; readonly current?: string }): Named => {
  if (members.value === undefined) throw new Error('A sidebar needs a value.');
  for (const flag of ['beside', 'after', 'narrow'] as const) {
    if (members[flag] !== undefined && typeof members[flag] !== 'boolean') throw new Error(`A sidebar's ${flag} is a boolean.`);
  }
  if (members.current !== undefined && typeof members.current !== 'string') throw new Error("A sidebar's current row ID is a string.");
  return new Named('sidebar', members);
};

/** What a link says of itself (spec 7.5): its title as a face shows it, and where it leads, as a sentence. */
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
  if (built.more !== undefined) for (const name of Object.keys(built.more)) entries.push([name, built.more[name] as Json]);
  return groupOf(entries);
}

/** Data, written as it is: JSON, or what `data()` hands on. A node is no data. */
function dataJson(built: Built | undefined): Json {
  if (built === null || typeof built !== 'object') {
    if (typeof built === 'string' || typeof built === 'number' || typeof built === 'boolean' || built === null) return built;
    throw new Error(`Data cannot hold ${typeof built === 'undefined' ? 'undefined' : `a ${typeof built}`}.`);
  }
  if (built instanceof Raw) return built.json;
  if (built instanceof Action || built instanceof Named || built instanceof NodeWith) throw new Error('A part\'s member that holds data cannot hold a node.');
  if (isList(built)) return (built as readonly Built[]).map(dataJson);
  const out: { [name: string]: Json } = {};
  for (const name of Object.keys(built)) {
    const member = (built as BuiltGroup)[name];
    if (member !== undefined) put(out, name, dataJson(member));
  }
  return out;
}

/** A key of a group: none starts with `$` (spec 3.3). */
function keyChecked(key: string): string {
  if (key.charCodeAt(0) === 36) throw new Error(`No key starts with $: ${JSON.stringify(key)} is one (spec 3.3).`);
  return key;
}

/** A group's members, each a node. In a list, a member `id` that is a string is the row's own `id` (spec 3.4). */
function groupJson(members: BuiltGroup, words: { readonly [word: string]: string } | undefined, inList: boolean): JsonGroup {
  const out: { [name: string]: Json } = {};
  const inside: { [name: string]: Json } = {};
  const id = inList ? members.id : undefined;
  for (const key of Object.keys(members)) {
    const member = members[key];
    if (member === undefined || (key === 'id' && typeof id === 'string')) continue;
    put(inside, keyChecked(key), toJson(member));
  }
  out[MARK] = 'group';
  if (typeof id === 'string') out.id = id;
  if (words !== undefined) Object.assign(out, words);
  out.members = inside;
  return out;
}

function listJson(items: readonly Built[], words: { readonly [word: string]: string } | undefined): JsonGroup {
  return { [MARK]: 'list', ...words, items: items.map(item => toJson(item, true)) };
}

/**
 * A named part: its own members as section 7 says, data or nodes, in the order it gives them (spec 4.1), and then the
 * app's own, each a node, in the app's order.
 */
function partJson(part: Named): JsonGroup {
  const out: { [name: string]: Json } = { [MARK]: part.name };
  const own = fieldsOf(part.name);
  const holding = (own === undefined ? undefined : NODE_MEMBERS[part.name]) ?? {};
  const given = Object.keys(part.members);
  const names = own === undefined ? given : [...own.filter(name => given.includes(name)), ...given.filter(name => !own.includes(name))];
  for (const name of names) {
    const member = part.members[name];
    if (member === undefined) continue;
    if (own === undefined || !own.includes(name)) put(out, keyChecked(name), toJson(member));
    else if (holding[name] === 'node') put(out, name, toJson(member));
    else if (holding[name] === 'nodes') put(out, name, (member as readonly Built[]).map(each => toJson(each, true)));
    else put(out, name, dataJson(member));
  }
  return out;
}

/**
 * A built tree in the written form (spec section 4): every node an object whose `$` says what it is, a plain value, a
 * plain object and an array written as a value, a group and a list. `inList` says that the node is an item of a list,
 * where a plain object's string `id` is the row's own.
 */
export function toJson(built: Built, inList = false): Json {
  if (built === null || typeof built !== 'object') {
    if (typeof built === 'string' || typeof built === 'number' || typeof built === 'boolean' || built === null) return { [MARK]: 'value', value: built };
    throw new Error(`A tree cannot hold ${typeof built === 'undefined' ? 'undefined' : `a ${typeof built}`}.`);
  }
  if (built instanceof Raw) throw new Error('JSON handed on as it is goes in data(json, {description}).');
  if (isList(built)) return listJson(built as readonly Built[], undefined);
  if (built instanceof Action) return actionJson(built);
  if (built instanceof Named) return partJson(built);
  if (built instanceof NodeWith) {
    if (built.kind === 'value') return { [MARK]: 'value', ...built.words, value: built.held as Json };
    if (built.kind === 'list') return listJson(built.held as readonly Built[], built.words);
    return groupJson(built.held as BuiltGroup, built.words, inList);
  }
  return groupJson(built as BuiltGroup, undefined, inList);
}

/**
 * A built tree as JSON text: `toJson` and then the engine's own writer. Writing the text in one pass of plain code
 * was measured at four times the cost of this (`measure/writing.ts`).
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
    if (own(fields, name) || own(more, name)) throw new Unread(`${where(path)}The field ${JSON.stringify(name)} is written twice.`);
    if (FIELDS.indexOf(name) < 0) {
      put(more, name, value);
      others = true;
      continue;
    }
    const problem = fieldProblem(name, value);
    if (problem !== undefined) throw new Unread(`${where([...path, `$${name}`])}${problem}`);
    fields[name] = value;
  }
  if (others) fields.more = more;
  return new Action(fields as ActionFields);
}

/** The own fields of a value, a group or a list that are its title, description and format. */
function wordsFrom(json: JsonGroup): { [word: string]: string } | undefined {
  const said: { [word: string]: string } = {};
  for (const word of ['title', 'description', 'format']) {
    const text = memberOf(json, word);
    if (typeof text === 'string') said[word] = text;
  }
  return Object.keys(said).length === 0 ? undefined : said;
}

function builtFrom(json: Json, path: Step[]): Built {
  if (json === null || typeof json !== 'object' || isList(json)) throw new Unread(`${where(path)}A node is an object whose \`$\` says what it is.`);
  const mark = memberOf(json, MARK);
  if (typeof mark !== 'string') throw new Unread(`${where(path)}The member \`$\` says what a node is, and must be a string.`);
  const said = wordsFrom(json);
  const within = <T>(step: Step, make: () => T): T => {
    path.push(step);
    const made = make();
    path.pop();
    return made;
  };
  switch (mark) {
    case 'action':
      return actionFrom(json, path);
    case 'value': {
      const held = memberOf(json, 'value') as null | boolean | number | string;
      return said === undefined ? held : new NodeWith('value', held, said);
    }
    case 'list': {
      const items = memberOf(json, 'items');
      if (!isList(items)) throw new Unread(`${where(path)}A list has its \`items\`.`);
      const made = items.map((item, index) => within(index, () => builtFrom(item, path)));
      return said === undefined ? made : new NodeWith('list', made, said);
    }
    case 'group': {
      const inside = memberOf(json, 'members');
      if (inside === null || typeof inside !== 'object' || isList(inside)) throw new Unread(`${where(path)}A group has its \`members\`.`);
      const members: { [key: string]: Built } = {};
      // A row's own `id` goes back among its members, where `toJson` takes it from in a list.
      const id = memberOf(json, 'id');
      if (typeof id === 'string') members.id = id;
      for (const [key, member] of entriesOf(inside)) {
        if (own(members, key)) throw new Unread(`${where(path)}The key ${JSON.stringify(key)} occurs twice.`);
        Object.defineProperty(members, key, { value: within(key, () => builtFrom(member, path)), writable: true, enumerable: true, configurable: true });
      }
      return said === undefined ? members : new NodeWith('group', members, said);
    }
    default: {
      const ownMembers = fieldsOf(mark);
      const holding = (ownMembers === undefined ? undefined : NODE_MEMBERS[mark]) ?? {};
      const members: { [key: string]: Built } = {};
      for (const [name, member] of entriesOf(json)) {
        if (name === MARK) continue;
        const isOwn = ownMembers !== undefined && ownMembers.includes(name);
        const step = isOwn ? `$${name}` : name;
        let made: Built;
        if (!isOwn || holding[name] === 'node') made = within(step, () => builtFrom(member, path));
        else if (holding[name] === 'nodes' && isList(member)) made = within(step, () => member.map((each, index) => within(index, () => builtFrom(each, path))));
        else made = mark === 'data' && name === 'value' ? new Raw(member) : member;
        Object.defineProperty(members, name, { value: made, writable: true, enumerable: true, configurable: true });
      }
      return new Named(mark, members);
    }
  }
}

/**
 * A tree of the written form as a server would have built it: an `Action` for each action, a `Named` for each named
 * part, a plain value, object or array for a value, a group or a list with no title or description of its own, and a
 * `NodeWith` for one with. It fails, with a sentence that names the path, where a node has no `$`, where a key or a
 * field occurs twice, and where a field of an action that this version knows is of the wrong kind.
 */
export function fromJson(json: Json): Result<Built> {
  try {
    return { ok: true, value: builtFrom(json, []) };
  } catch (error) {
    if (error instanceof Unread) return { ok: false, sentence: error.message };
    throw error;
  }
}

/** The row of a list that has this `id`, or undefined where none or two have it. */
function rowOf(list: readonly Built[], id: string): Built | undefined {
  let found: Built | undefined;
  for (const item of list) {
    const itsId = item instanceof Named ? item.members.id
      : item instanceof NodeWith ? (item.kind === 'group' ? (item.held as BuiltObject).id : undefined)
      : item !== null && typeof item === 'object' && isPlain(item) ? (item as BuiltObject).id
      : undefined;
    if (itsId !== id) continue;
    if (found !== undefined) return undefined;
    found = item;
  }
  return found;
}

/**
 * The action a path names in a built tree (spec 3.8), or undefined. An action's name holds strings only, a row named
 * by its `id`, a part's own member by `$` and its name.
 */
export function actionAt(tree: Built, path: Path): Action | undefined {
  let here: Built | undefined = tree;
  for (const step of path) {
    if (typeof step !== 'string') return undefined;
    if (here instanceof NodeWith) here = here.kind === 'value' ? undefined : here.held;
    if (here === null || here === undefined || typeof here !== 'object' || here instanceof Action || here instanceof Raw) return undefined;
    if (here instanceof Named) {
      const name = step.charCodeAt(0) === 36 ? step.slice(1) : step;
      const isOwn = fieldsOf(here.name)?.includes(name) ?? false;
      if (isOwn !== (step.charCodeAt(0) === 36)) return undefined;
      here = own(here.members, name) ? here.members[name] : undefined;
    } else if (isList(here)) here = rowOf(here as readonly Built[], step);
    else here = step.charCodeAt(0) !== 36 && own(here, step) ? (here as BuiltObject)[step] : undefined;
  }
  return here instanceof Action ? here : undefined;
}
