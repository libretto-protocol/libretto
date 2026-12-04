/**
 * Applying a difference (spec 5.2 and 5.3) to a tree held in the written form.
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

/** The member that marks an action or a named part (spec 4.1). */
export const MARK = '$';
/** A plain object that this call made and may write to. */
type Members = { [name: string]: Json };
/** What a step goes into: a group, a named part or an action, or a list. */
type Holder = Members | Json[];
type Slot = string | number;
type Kind = 'set' | 'remove' | 'insert' | 'append' | 'move';
const KINDS: readonly Kind[] = ['set', 'remove', 'insert', 'append', 'move'];
/** An action's fields in the order they are written (spec 4.1). */
export const FIELDS: readonly string[] = ['title', 'description', 'input', 'output', 'effect', 'off'];

/** Thrown where a change does not fit, and turned into a sentence at the edge. */
class Misfit extends Error {}

const own = (object: object, name: string): boolean => Object.prototype.hasOwnProperty.call(object, name);
const isObject = (value: unknown): value is Members => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The name a key is written under: a key that starts with `$` takes one more `$` in front (spec 4.2). */
export const nameOf = (key: string): string => key.charCodeAt(0) === 36 ? MARK + key : key;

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
 * which spec 3.2 allows: its place says nothing.
 */
export function groupOf(entries: ReadonlyArray<readonly [string, Json]>): JsonGroup {
  const object: Members = {};
  for (const entry of entries) put(object, entry[0], entry[1]);
  return object;
}

/**
 * Where the row with this `id` is in a list (spec 3.3), or -1. A row is a group or a named part whose `id` is this
 * string. Where two items have the `id`, it names nothing: the list is not a list of rows.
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

const present = (holder: Members, name: string): boolean => own(holder, name);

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

/** Where a step leads in a holder: a position of a list, or a member's written name. A step that names nothing does not fit. */
function slotOf(holder: Holder, step: Step, said: string): Slot {
  if (Array.isArray(holder)) {
    const index = typeof step === 'number' ? step : rowAt(holder, step);
    if (index < 0 || index >= holder.length) throw new Misfit(`${said} names nothing.`);
    return index;
  }
  if (typeof step !== 'string') throw new Misfit(`${said} names a position, and what holds it is not a list.`);
  const name = nameOf(step);
  if (!present(holder, name)) throw new Misfit(`${said} names nothing.`);
  return name;
}

/** The members of a group with one put in front of a neighbour, taken from its old place where it had one. */
function placed(holder: Members, name: string, value: Json, before: Step): JsonGroup {
  if (typeof before !== 'string') throw new Misfit('`before` names a position, and a group has keys.');
  const neighbour = nameOf(before);
  if (neighbour === name) throw new Misfit('`before` names the node that is moved.');
  if (!present(holder, neighbour)) throw new Misfit(`\`before\` names ${JSON.stringify(before)}, which is not there.`);
  const entries: Array<[string, Json]> = [];
  for (const entry of entriesOf(holder)) {
    if (entry[0] === neighbour) entries.push([name, value]);
    if (entry[0] !== name) entries.push(entry);
  }
  return groupOf(entries);
}

/** An action with one more field, its fields in the order they are written: the six this version knows, then any others. */
function withField(action: Members, name: string, value: Json): JsonGroup {
  const entries: Array<[string, Json]> = [[MARK, 'action']];
  for (const field of FIELDS) {
    const was = field === name ? value : memberOf(action as JsonGroup, field);
    if (was !== undefined) entries.push([field, was]);
  }
  for (const entry of entriesOf(action as JsonGroup)) if (entry[0] !== MARK && FIELDS.indexOf(entry[0]) < 0) entries.push(entry);
  if (FIELDS.indexOf(name) < 0) entries.push([name, value]);
  return groupOf(entries);
}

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
    if (!isObject(top) || memberOf(top as JsonGroup, MARK) !== undefined) throw new Misfit('the top of a tree is a group.');
    // Not one of this run's own: a later change copies it before writing to it.
    brought(run, top);
    run.top = top;
    return;
  }

  // Down to what holds the last step, copying on the way whatever this run has not made itself.
  let parent: Holder | undefined;
  let parentSlot: Slot = 0;
  let holder: Holder = run.top = mine(run, run.top);
  const last = steps.length - 1;
  for (let depth = 0; depth < last; depth++) {
    const slot = slotOf(holder, steps[depth] as Step, show(steps, depth + 1));
    const child = get(holder, slot);
    if (child === null || typeof child !== 'object') throw new Misfit(`${show(steps, depth + 1)} holds nothing a step can go into.`);
    if (depth < last - 1 && !Array.isArray(child) && memberOf(child as JsonGroup, MARK) === 'action') throw new Misfit(`${show(steps, depth + 3)} goes inside a field of an action.`);
    const copy = mine(run, child as Holder);
    set(holder, slot, copy);
    parent = holder;
    parentSlot = slot;
    holder = copy;
  }
  const step = steps[last] as Step;
  const said = show(steps);
  /** Puts a group that had to be made anew where the old one was. */
  const replace = (fresh: JsonGroup): void => {
    if (run.made !== undefined) run.made.add(fresh);
    if (parent === undefined) run.top = fresh as Holder;
    else set(parent, parentSlot, fresh);
  };

  if (Array.isArray(holder)) {
    switch (kind) {
      case 'set': {
        const index = slotOf(holder, step, said) as number;
        if (before !== undefined) throw new Misfit('a set that replaces something carries no `before`.');
        const node = change.set as Json;
        if (typeof step === 'string' && !(isObject(node) && memberOf(node as JsonGroup, 'id') === step)) throw new Misfit(`what replaces the row ${JSON.stringify(step)} keeps that \`id\`.`);
        brought(run, node);
        holder[index] = node;
        return;
      }
      case 'remove': {
        if (change.remove !== true) throw new Misfit('`remove` is true.');
        holder.splice(slotOf(holder, step, said) as number, 1);
        return;
      }
      case 'move': {
        if (change.move !== true) throw new Misfit('`move` is true.');
        const from = slotOf(holder, step, said) as number;
        const item = holder[from] as Json;
        if (before === undefined) {
          holder.splice(from, 1);
          holder.push(item);
          return;
        }
        // A position in `before` counts the list as it is before the change.
        const to = slotOf(holder, before, '`before`') as number;
        if (to === from) throw new Misfit('`before` names the node that is moved.');
        holder.splice(from, 1);
        holder.splice(to > from ? to - 1 : to, 0, item);
        return;
      }
      default:
    }
  } else {
    if (typeof step !== 'string') throw new Misfit(`${said} names a position, and what holds it is not a list.`);
    const name = nameOf(step);
    const isAction = memberOf(holder, MARK) === 'action';
    switch (kind) {
      case 'set': {
        const node = change.set as Json;
        brought(run, node);
        if (present(holder, name)) {
          if (before !== undefined) throw new Misfit('a set that replaces something carries no `before`.');
          set(holder, name, node);
          return;
        }
        if (isAction) {
          if (before !== undefined) throw new Misfit('a field of an action has no place to be put in front of.');
          replace(withField(holder, name, node));
          return;
        }
        if (before !== undefined) {
          replace(placed(holder, name, node, before));
          return;
        }
        // A key is added at the end. One that reads as a whole number goes where JavaScript puts it.
        put(holder, name, node);
        return;
      }
      case 'remove': {
        if (change.remove !== true) throw new Misfit('`remove` is true.');
        if (!present(holder, name)) throw new Misfit(`${said} names nothing.`);
        delete holder[name];
        return;
      }
      case 'move': {
        if (change.move !== true) throw new Misfit('`move` is true.');
        if (isAction) throw new Misfit('a field of an action has no place to move to.');
        if (!present(holder, name)) throw new Misfit(`${said} names nothing.`);
        const node = get(holder, name);
        if (before !== undefined) {
          replace(placed(holder, name, node, before));
          return;
        }
        delete holder[name];
        put(holder, name, node);
        return;
      }
      default:
        if (isAction && kind === 'insert') throw new Misfit('a field of an action is not a list of nodes.');
    }
  }

  // An insert and an append name what they change itself: a list, or a string.
  const slot = slotOf(holder, step, said);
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
  if (!Array.isArray(target)) throw new Misfit(`${said} is not a list.`);
  const list = mine(run, target as Json[]);
  set(holder, slot, list);
  for (const node of nodes) brought(run, node);
  if (before === undefined) {
    for (const node of nodes) list.push(node as Json);
    return;
  }
  const after = list.splice(slotOf(list, before, '`before`') as number);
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
