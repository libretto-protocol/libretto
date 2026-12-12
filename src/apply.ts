/**
 * Applying a difference (spec 5.2 and 5.3) to a tree held in the written form. A change's path names nodes (spec
 * 3.8): this file finds where in the JSON each step leads, through a group's `members` and a list's `items`.
 *
 * This file imports nothing that runs, so a page that only follows a scene takes this file and no other. The few
 * helpers the rest of the library shares with it (how a key is written, how a group is held, how a row is found) are
 * defined here for that reason, and exported.
 *
 * There are two forms. `apply` shares: the tree it is given is left as it was, and only the objects and arrays on a
 * change's path are copied, so what did not change is the same object in the tree it answers. A view that changes a
 * little costs the little that changed. `applyInPlace` writes into the tree it is given and copies nothing of it.
 * After either, neither tree nor the changes may be written to by the caller, since the answer holds parts of both.
 */
import type { Change, Json, JsonGroup, JsonList, Limits, Result, Step } from './types.ts';

/** The member that says what a node is (spec 4.1). */
export const MARK = '$';
/** A plain object that this call made and may write to. */
type Members = { [name: string]: Json };
/** What a step goes into: a node, a group's members or a record, or a list. */
type Holder = Members | Json[];
type Slot = string | number;
type Kind = 'set' | 'remove' | 'insert' | 'append' | 'move';
const KINDS: readonly Kind[] = ['set', 'remove', 'insert', 'append', 'move'];
/** An action's fields in the order they are written (spec 4.1). */
export const FIELDS: readonly string[] = ['title', 'description', 'input', 'output', 'effect', 'off'];
/** The fields of every node that is not a named part, in the order they are written (spec 4.1). */
export const NODE_FIELDS: { readonly [kind: string]: readonly string[] } = {
  value: ['title', 'description', 'format', 'value'],
  group: ['id', 'title', 'description', 'members'],
  list: ['title', 'description', 'items'],
  action: FIELDS,
};
/** Each named part's own members (spec section 7), in the order they are written. A path names each with `$`. */
export const PART_MEMBERS: { readonly [part: string]: readonly string[] } = {
  conversation: ['id', 'title', 'description', 'messages', 'open', 'multiline', 'say', 'approvals', 'error'],
  approval: ['id', 'title', 'description', 'summary'],
  field: ['title', 'description', 'value', 'set'],
  image: ['title', 'description', 'src'],
  link: ['title', 'description', 'to'],
  sidebar: ['value', 'beside', 'after', 'narrow', 'current'],
  data: ['title', 'description', 'value'],
};

/**
 * The own members of a part that hold nodes (spec section 7): one node, or a list of them, as a conversation's approvals. Every
 * other own member holds data, written as it is.
 */
export const NODE_MEMBERS: { readonly [part: string]: { readonly [member: string]: 'node' | 'nodes' } } = {
  conversation: { say: 'node', approvals: 'nodes' },
  field: { set: 'node' },
  sidebar: { value: 'node' },
};

/** The own members of a part that hold a list of records with an `id` (spec 3.8, 7.1): a conversation's `messages`. */
export const RECORD_MEMBERS: { readonly [part: string]: readonly string[] } = { conversation: ['messages'] };

/** Whether a part's own member holds data, which no path goes inside (spec 3.8, 5.2). */
export const holdsData = (mark: string, name: string): boolean =>
  isOwnMember(mark, name) && NODE_MEMBERS[mark]?.[name] === undefined && !(RECORD_MEMBERS[mark]?.includes(name) ?? false);

/** Thrown where a change does not fit, and turned into a sentence at the edge. */
class Misfit extends Error {}

const own = (object: object, name: string): boolean => Object.prototype.hasOwnProperty.call(object, name);
const isObject = (value: unknown): value is Members => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The member of a JSON object under a written name, or undefined. Never something inherited. */
export function memberOf(object: JsonGroup, name: string): Json | undefined {
  return own(object, name) ? object[name] : undefined;
}

/** A JSON object's members as they are written, in order. */
export function entriesOf(object: JsonGroup): Array<[string, Json]> {
  const entries: Array<[string, Json]> = [];
  for (const name of Object.keys(object)) entries.push([name, object[name] as Json]);
  return entries;
}

/** Writes a member into a plain object as its own, whatever its name is. */
export function put(object: { [name: string]: Json }, name: string, value: Json): void {
  if (name === '__proto__') Object.defineProperty(object, name, { value, writable: true, enumerable: true, configurable: true });
  else object[name] = value;
}

/**
 * A JSON object of these members in this order. A key that reads as a whole number goes where JavaScript puts it,
 * which spec 3.3 allows: its place says nothing.
 */
export function groupOf(entries: ReadonlyArray<readonly [string, Json]>): JsonGroup {
  const object: Members = {};
  for (const entry of entries) put(object, entry[0], entry[1]);
  return object;
}

/** What a node is, by its mark: `value`, `group`, `list`, `action`, or a part's name. Undefined for anything else. */
export function markOf(node: Json | undefined): string | undefined {
  if (!isObject(node)) return undefined;
  const mark = memberOf(node, MARK);
  return typeof mark === 'string' ? mark : undefined;
}

/** Whether a member of a node is one the protocol defines, which a path names with `$` (spec 3.8). */
export function isOwnMember(mark: string | undefined, name: string): boolean {
  if (mark === undefined) return true;
  const fields = fieldsOf(mark);
  return fields !== undefined && fields.includes(name);
}

/** The fields a node of this mark has, in the order they are written, or undefined for a part this version does not know. */
export function fieldsOf(mark: string): readonly string[] | undefined {
  return own(NODE_FIELDS, mark) ? NODE_FIELDS[mark] : own(PART_MEMBERS, mark) ? PART_MEMBERS[mark] : undefined;
}

/** Whether a mark is one of the four kinds of node that are not a named part (spec 3.1). */
export const isKind = (mark: string | undefined): boolean => mark !== undefined && own(NODE_FIELDS, mark);

/**
 * Where the row with this `id` is in a list's items (spec 3.4), or -1. A row is a group or a named part whose `id`
 * is this string, a group's being its own beside its members. Where two items have the `id`, it names nothing.
 */
export function rowAt(list: JsonList, id: string): number {
  let found = -1;
  for (let index = 0; index < list.length; index++) {
    const item = list[index];
    if (!isObject(item) || memberOf(item as JsonGroup, 'id') !== id) continue;
    if (found >= 0) return -1;
    found = index;
  }
  if (found < 0 || id === '' || memberOf(list[found] as JsonGroup, MARK) === 'action') return -1;
  return found;
}

/**
 * What a step names under a node, or undefined (spec 3.8). At a group a string step is a member's key; at a list a
 * row's `id` or a position; at a named part one of the app's own members. A step that starts with `$` names a field
 * the protocol defines, as it is. At a list of records, a conversation's `messages`, a step is a record's `id` or a position.
 */
export function stepInto(here: Json | undefined, step: Step): Json | undefined {
  if (Array.isArray(here)) {
    const index = typeof step === 'number' ? step : rowAt(here, step);
    return Number.isInteger(index) && index >= 0 && index < here.length ? here[index] : undefined;
  }
  if (!isObject(here)) return undefined;
  const mark = markOf(here);
  if (typeof step === 'number') return mark === 'list' ? stepInto(memberOf(here, 'items'), step) : undefined;
  if (step.charCodeAt(0) === 36) {
    const name = step.slice(1);
    return name === '' || name === 'members' || name === 'items' ? undefined : memberOf(here, name);
  }
  if (mark === 'group') { const members = memberOf(here, 'members'); return isObject(members) ? memberOf(members, step) : undefined; }
  if (mark === 'list') return stepInto(memberOf(here, 'items'), step);
  if (mark === undefined || isKind(mark) || isOwnMember(mark, step)) return undefined;
  return memberOf(here, step);
}

/** Whether a text is a string by spec 3.1: it holds no half of a surrogate pair. */
export function wellFormed(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit < 0xd800 || unit > 0xdfff) continue;
    if (unit > 0xdbff) return false;
    const next = text.charCodeAt(index + 1);
    if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    index++;
  }
  return true;
}

const show = (path: readonly unknown[], steps = path.length): string => JSON.stringify(path.slice(0, steps));

function get(holder: Holder, slot: Slot): Json {
  return Array.isArray(holder) ? holder[slot as number] as Json : holder[slot as string] as Json;
}

function set(holder: Holder, slot: Slot, value: Json): void {
  if (Array.isArray(holder)) holder[slot as number] = value;
  else put(holder, slot as string, value);
}

/**
 * One run: the top of the tree so far, and what this run may write to. In the sharing form that is what the run made
 * itself (`made`). In the form that writes in place it is everything but what came in with a change (`foreign`).
 */
interface Run { top: Holder; readonly made: Set<object> | undefined; readonly foreign: Set<object> | undefined; readonly limits: Limits }

/** A holder this run may write to: the one given where it may, and a copy of it where not. */
function mine<T extends Holder>(run: Run, holder: T): T {
  if (run.made !== undefined ? run.made.has(holder) : !(run.foreign as Set<object>).has(holder)) return holder;
  const copy = (Array.isArray(holder) ? holder.slice() : { ...holder }) as T;
  if (run.made !== undefined) run.made.add(copy);
  // What a change brought stays the change's own, all the way down: a copy's children are still the change's.
  else for (const child of Array.isArray(copy) ? copy : Object.values(copy)) if (child !== null && typeof child === 'object') (run.foreign as Set<object>).add(child);
  return copy;
}

/** Notes a node that came in with a change, so that the run never writes to it. */
function brought(run: Run, node: unknown): void {
  if (run.foreign !== undefined && node !== null && typeof node === 'object') run.foreign.add(node);
}

function checkStep(step: unknown, limits: Limits, what: string): asserts step is Step {
  if (typeof step === 'string') {
    if (limits.stepLength !== undefined && step.length > limits.stepLength) throw new Misfit(`${what} is a step of ${step.length} characters, and at most ${limits.stepLength} are taken.`);
    return;
  }
  if (typeof step !== 'number' || !Number.isInteger(step) || step < 0) throw new Misfit(`${what} is neither a string nor a whole number that is not negative.`);
}

/**
 * Where a step leads from a node this run may write to (spec 3.8): the holder of what it names, made this run's own
 * where it is a group's `members` or a list's `items`, and the slot in it. `field` says that the step named a field
 * of the node itself, with `$`. The slot need not be there: the caller says what it takes.
 */
function place(run: Run, here: Holder, step: Step, said: string): { holder: Holder; slot: Slot; field: boolean } {
  if (Array.isArray(here)) {
    if (typeof step === 'number') return { holder: here, slot: step, field: false };
    return { holder: here, slot: rowAt(here, step), field: false };
  }
  const mark = markOf(here);
  /** A group's members or a list's items, made this run's own. */
  const inner = (name: 'members' | 'items'): Holder => {
    const held = memberOf(here, name);
    if (name === 'members' ? !isObject(held) : !Array.isArray(held)) throw new Misfit(`${said} goes into a ${mark} that has no \`${name}\`.`);
    const copy = mine(run, held as Holder);
    put(here, name, copy as Json);
    return copy;
  };
  if (typeof step === 'number') {
    if (mark !== 'list') throw new Misfit(`${said} names a position, and what holds it is not a list.`);
    return { holder: inner('items'), slot: step, field: false };
  }
  if (step.charCodeAt(0) === 36) {
    const name = step.slice(1);
    if (name === '' || name === 'members' || name === 'items' || name === MARK) throw new Misfit(`${said} names no field.`);
    return { holder: here, slot: name, field: true };
  }
  if (mark === 'group') return { holder: inner('members'), slot: step, field: false };
  if (mark === 'list') {
    const items = inner('items') as Json[];
    return { holder: items, slot: rowAt(items, step), field: false };
  }
  if (mark === undefined || isKind(mark)) throw new Misfit(`${said} names nothing: a field is named with \`$\`.`);
  if (isOwnMember(mark, step)) throw new Misfit(`${said} names a member of a ${mark} that the protocol defines, which is named with \`$\`.`);
  return { holder: here, slot: step, field: false };
}

/** Whether a slot holds something. */
const there = (holder: Holder, slot: Slot): boolean =>
  Array.isArray(holder) ? typeof slot === 'number' && slot >= 0 && slot < holder.length : own(holder, slot as string);

/** The members of a group with one put in front of a neighbour, taken from its old place where it had one. */
function placed(holder: Members, name: string, value: Json, before: Step): JsonGroup {
  if (typeof before !== 'string') throw new Misfit('`before` names a position, and a group has keys.');
  if (before === name) throw new Misfit('`before` names the node that is moved.');
  if (!own(holder, before)) throw new Misfit(`\`before\` names ${JSON.stringify(before)}, which is not there.`);
  const entries: Array<[string, Json]> = [];
  for (const entry of entriesOf(holder)) {
    if (entry[0] === before) entries.push([name, value]);
    if (entry[0] !== name) entries.push(entry);
  }
  return groupOf(entries);
}

/** A node with one more field, its fields in the order they are written: those this version knows, then any others. */
function withField(node: Members, name: string, value: Json): JsonGroup {
  const mark = markOf(node);
  const known = mark === undefined ? [] : fieldsOf(mark) ?? [];
  const entries: Array<[string, Json]> = mark === undefined ? [] : [[MARK, mark]];
  for (const field of known) {
    const was = field === name ? value : memberOf(node as JsonGroup, field);
    if (was !== undefined) entries.push([field, was]);
  }
  for (const entry of entriesOf(node as JsonGroup)) if (entry[0] !== MARK && !known.includes(entry[0])) entries.push(entry);
  if (!known.includes(name)) entries.push([name, value]);
  return groupOf(entries);
}

/** The fields no node may be without (spec 4.1). */
const REQUIRED: { readonly [mark: string]: string } = { value: 'value', group: 'members', list: 'items' };

function one(run: Run, given: unknown): void {
  if (!isObject(given)) throw new Misfit('it is not a change.');
  const change = given as { readonly [name: string]: unknown };
  const path = change.path;
  if (!Array.isArray(path)) throw new Misfit('it has no path.');
  const { limits } = run;
  if (limits.steps !== undefined && path.length > limits.steps) throw new Misfit(`its path has ${path.length} steps, and at most ${limits.steps} are taken.`);
  for (let index = 0; index < path.length; index++) checkStep(path[index], limits, `Step ${index} of its path`);
  const steps = path as Step[];

  let kind: Kind | undefined;
  for (const each of KINDS) {
    if (!own(change, each) || change[each] === undefined) continue;
    if (kind !== undefined) throw new Misfit(`it says both ${kind} and ${each}.`);
    kind = each;
  }
  if (kind === undefined) throw new Misfit('it says none of set, remove, insert, append and move.');
  const before = change.before as Step | undefined;
  if (before !== undefined) {
    if (kind === 'remove' || kind === 'append') throw new Misfit(`a ${kind} carries no \`before\`.`);
    checkStep(before, limits, '`before`');
  }

  if (steps.length === 0) {
    if (kind !== 'set') throw new Misfit(`only a set names the top of the tree, and this is ${kind === 'insert' || kind === 'append' ? 'an' : 'a'} ${kind}.`);
    if (before !== undefined) throw new Misfit('a set that replaces something carries no `before`.');
    const top = change.set;
    if (markOf(top as Json) !== 'group') throw new Misfit('the top of a tree is a group.');
    // Not one of this run's own: a later change copies it before writing to it.
    brought(run, top);
    run.top = top as Holder;
    return;
  }

  // Down to what holds the last step, copying on the way whatever this run has not made itself.
  let parent: Holder | undefined;
  let parentSlot: Slot = 0;
  let here: Holder = run.top = mine(run, run.top);
  const last = steps.length - 1;
  for (let depth = 0; depth < last; depth++) {
    const mark = Array.isArray(here) ? undefined : markOf(here);
    // An action, a value and data hold nothing a path goes into but their fields, and a field is the last step.
    if (mark === 'action' || mark === 'value' || mark === 'data') throw new Misfit(`${show(steps, depth + 2)} goes inside a field of ${mark === 'action' ? 'an action' : `a ${mark}`}.`);
    // A part's own member that holds data, and a record's member, are a path's last step.
    const at = steps[depth] as Step;
    if (!Array.isArray(here) && typeof at === 'string' && at.charCodeAt(0) === 36 && (mark === undefined || holdsData(mark, at.slice(1)))) {
      throw new Misfit(`${show(steps, depth + 2)} goes inside data.`);
    }
    const said = show(steps, depth + 1);
    const { holder, slot } = place(run, here, steps[depth] as Step, said);
    if (!there(holder, slot)) throw new Misfit(`${said} names nothing.`);
    const child = get(holder, slot);
    if (child === null || typeof child !== 'object') throw new Misfit(`${said} holds nothing a step can go into.`);
    const copy = mine(run, child as Holder);
    set(holder, slot, copy);
    parent = holder;
    parentSlot = slot;
    here = copy;
  }
  const step = steps[last] as Step;
  const said = show(steps);
  /** Puts a node that had to be made anew where the old one was. */
  const replace = (fresh: JsonGroup): void => {
    if (run.made !== undefined) run.made.add(fresh);
    if (parent === undefined) run.top = fresh as Holder;
    else set(parent, parentSlot, fresh);
  };
  const { holder, slot, field } = place(run, here, step, said);
  const isThere = there(holder, slot);

  if (Array.isArray(holder)) {
    switch (kind) {
      case 'set': {
        if (!isThere) throw new Misfit(`${said} names nothing.`);
        if (before !== undefined) throw new Misfit('a set that replaces something carries no `before`.');
        const node = change.set as Json;
        if (typeof step === 'string' && !(isObject(node) && memberOf(node as JsonGroup, 'id') === step)) throw new Misfit(`what replaces the row ${JSON.stringify(step)} keeps that \`id\`.`);
        brought(run, node);
        holder[slot as number] = node;
        return;
      }
      case 'remove': {
        if (change.remove !== true) throw new Misfit('`remove` is true.');
        if (!isThere) throw new Misfit(`${said} names nothing.`);
        holder.splice(slot as number, 1);
        return;
      }
      case 'move': {
        if (change.move !== true) throw new Misfit('`move` is true.');
        if (!isThere) throw new Misfit(`${said} names nothing.`);
        const from = slot as number;
        const item = holder[from] as Json;
        if (before === undefined) {
          holder.splice(from, 1);
          holder.push(item);
          return;
        }
        // A position in `before` counts the list as it is before the change.
        const to = typeof before === 'number' ? before : rowAt(holder, before);
        if (to < 0 || to >= holder.length) throw new Misfit('`before` names nothing.');
        if (to === from) throw new Misfit('`before` names the node that is moved.');
        holder.splice(from, 1);
        holder.splice(to > from ? to - 1 : to, 0, item);
        return;
      }
      default:
    }
  } else {
    const name = slot as string;
    const mark = markOf(holder);
    switch (kind) {
      case 'set': {
        const node = change.set as Json;
        brought(run, node);
        if (isThere) {
          if (before !== undefined) throw new Misfit('a set that replaces something carries no `before`.');
          set(holder, name, node);
          return;
        }
        if (field) {
          if (before !== undefined) throw new Misfit('a field has no place to be put in front of.');
          replace(withField(holder, name, node));
          return;
        }
        if (before !== undefined) {
          const fresh = placed(holder, name, node, before);
          if (markOf(here) === 'group') {
            if (run.made !== undefined) run.made.add(fresh);
            put(here as Members, 'members', fresh);
          } else replace(fresh);
          return;
        }
        // A key is added at the end. One that reads as a whole number goes where JavaScript puts it.
        put(holder, name, node);
        return;
      }
      case 'remove': {
        if (change.remove !== true) throw new Misfit('`remove` is true.');
        if (!isThere) throw new Misfit(`${said} names nothing.`);
        if (field && mark !== undefined && own(REQUIRED, mark) && REQUIRED[mark] === name) throw new Misfit(`a ${mark} is never without its \`${name}\`.`);
        delete holder[name];
        return;
      }
      case 'move': {
        if (change.move !== true) throw new Misfit('`move` is true.');
        if (field || markOf(here) !== 'group') throw new Misfit(`${said} names nothing that has a place to move to.`);
        if (!isThere) throw new Misfit(`${said} names nothing.`);
        const node = get(holder, name);
        if (before !== undefined) {
          const fresh = placed(holder, name, node, before);
          if (run.made !== undefined) run.made.add(fresh);
          put(here as Members, 'members', fresh);
          return;
        }
        delete holder[name];
        put(holder, name, node);
        return;
      }
      default:
    }
  }

  // An insert and an append name what they change itself: a list, or a string.
  if (!isThere) throw new Misfit(`${said} names nothing.`);
  const target = get(holder, slot);
  if (kind === 'append') {
    const text = change.append;
    if (typeof text !== 'string' || !wellFormed(text)) throw new Misfit('`append` is a string, and holds no half of a surrogate pair.');
    if (typeof target !== 'string') throw new Misfit(`${said} is not a string.`);
    set(holder, slot, target + text);
    return;
  }
  const nodes = change.insert;
  if (!Array.isArray(nodes)) throw new Misfit('`insert` is a list of nodes.');
  // A list's items, or a part's own list, as a conversation's messages.
  let list: Json[];
  if (markOf(target) === 'list') {
    const node = mine(run, target as Members);
    set(holder, slot, node);
    const items = memberOf(node, 'items');
    if (!Array.isArray(items)) throw new Misfit(`${said} is a list with no \`items\`.`);
    list = mine(run, items as Json[]);
    put(node, 'items', list);
  } else if (Array.isArray(target)) {
    list = mine(run, target as Json[]);
    set(holder, slot, list);
  } else throw new Misfit(`${said} is not a list.`);
  for (const node of nodes) brought(run, node);
  if (before === undefined) {
    for (const node of nodes) list.push(node as Json);
    return;
  }
  const at = typeof before === 'number' ? before : rowAt(list, before);
  if (at < 0 || at >= list.length) throw new Misfit('`before` names nothing.');
  const after = list.splice(at);
  for (const node of nodes) list.push(node as Json);
  for (const node of after) list.push(node);
}

function run(start: Run, changes: readonly Change[]): Result<JsonGroup> {
  const { limits } = start;
  if (!Array.isArray(changes)) return { ok: false, sentence: 'A difference is a list of changes.' };
  if (limits.changes !== undefined && changes.length > limits.changes) return { ok: false, sentence: `The difference has ${changes.length} changes, and at most ${limits.changes} are taken.` };
  let index = 0;
  try {
    for (; index < changes.length; index++) one(start, changes[index]);
  } catch (error) {
    if (error instanceof Misfit) return { ok: false, sentence: `Change ${index} does not fit: ${error.message}` };
    throw error;
  }
  return { ok: true, value: start.top as JsonGroup };
}

/**
 * The tree with a difference applied (spec 5.3): each change in order, to what the one before it left. This is the
 * form that shares: the tree given is left as it was, and only what lies on a change's path is copied.
 *
 * Where a change does not fit, the answer says so in a sentence and the tree given is as it was: the caller drops the
 * difference and reads the scene whole. These do not fit: a path or a `before` that names nothing or something of the
 * wrong kind; a change that says no kind, two kinds, or a kind this version does not know; a `set` that replaces
 * something and carries `before`; a `set` that names a row by its `id` and gives a node with another; and anything
 * over the caller's limits.
 */
export function apply(tree: JsonGroup, changes: readonly Change[], limits: Limits = {}): Result<JsonGroup> {
  return run({ top: tree as Holder, made: new Set(), foreign: undefined, limits }, changes);
}

/**
 * The same, written into the tree that is given: nothing of the tree is copied. For a caller that owns its tree and
 * keeps no older one. The changes are still never written to. Where a change does not fit, the tree is left part
 * changed and is of no more use: the caller drops it with the difference and reads the scene whole, as it would anyway.
 * The answer's tree is the one given, unless a change set the tree whole.
 */
export function applyInPlace(tree: JsonGroup, changes: readonly Change[], limits: Limits = {}): Result<JsonGroup> {
  return run({ top: tree as Holder, made: undefined, foreign: new Set(), limits }, changes);
}
