/**
 * Making a difference (spec 5.2) from two trees of the written form: what turns the first into the second, so that
 * `apply` of it to the first gives the second, every group's order included.
 *
 * A group's members are compared key by key: a key that went is removed, one that came is set in its place, and one
 * that changed its place is moved. A list of rows is compared by `id`, so a row that came, went or moved is one change
 * however many rows there are. Any other list is compared by position, and a list that only grew or shrank in one
 * place gets an insert or its removals. A text that grew at its end is an append. A node's own fields, an action's
 * among them, are compared field by field, each named with `$` (spec 3.8). Wherever the changes found under a node
 * would be written larger than the node itself, one `set` of the whole node stands in for them.
 *
 * Sizes are judged in characters of JSON, a string taken as its length with its quotes: an estimate, made without
 * writing anything.
 */
import { FIELDS, MARK, NODE_FIELDS, holdsData, isOwnMember, markOf, memberOf, wellFormed } from './apply.ts';
import { isList, isObject, namesOf, same } from './json.ts';
import type { Change, Json, JsonGroup, JsonList, JsonObject, Step } from './types.ts';

export type DifferenceOptions = {
  /**
   * `false`: every list is compared by position, and none by `id`. For a view that changes much at a high rate,
   * where finding the rows of every list at every step costs more than it saves (spec 5.3).
   */
  readonly rows?: boolean;
};

/** The written size of a value, or some number above `limit` as soon as it is known to pass it. */
function weigh(value: Json, limit: number): number {
  if (value === null) return 4;
  if (typeof value !== 'object') return typeof value === 'string' ? value.length + 2 : typeof value === 'number' ? String(value).length : value ? 4 : 5;
  let size = 2;
  if (isList(value)) {
    for (let index = 0; index < value.length; index++) {
      size += weigh(value[index] as Json, limit - size) + 1;
      if (size > limit) return size;
    }
    return size;
  }
  for (const name of Object.keys(value)) {
    size += name.length + 4 + weigh((value as JsonObject)[name] as Json, limit - size);
    if (size > limit) return size;
  }
  return size;
}

/** Of numbers that are all different, a longest run that rises, as a set: what can stay while the others move. */
function longestRising(values: readonly number[]): Set<number> {
  // ends[k] is where the smallest last value of a rising run of k + 1 values is, and back[i] is what comes before values[i] in its run.
  const ends: number[] = [];
  const back: number[] = [];
  for (let index = 0; index < values.length; index++) {
    const value = values[index] as number;
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((values[ends[middle] as number] as number) < value) low = middle + 1;
      else high = middle;
    }
    back[index] = low > 0 ? ends[low - 1] as number : -1;
    ends[low] = index;
  }
  const stay = new Set<number>();
  for (let index = ends.length > 0 ? ends[ends.length - 1] as number : -1; index >= 0; index = back[index] as number) stay.add(values[index] as number);
  return stay;
}

/** Where each row of a list of rows is, by `id` (spec 3.4), or undefined where the list is not one. */
function rowsOf(list: JsonList): Map<string, number> | undefined {
  const rows = new Map<string, number>();
  for (let index = 0; index < list.length; index++) {
    const item = list[index] as Json;
    if (item === null || typeof item !== 'object' || isList(item)) return undefined;
    const id = memberOf(item, 'id');
    if (typeof id !== 'string' || id === '' || rows.has(id) || memberOf(item, MARK) === 'action') return undefined;
    rows.set(id, index);
  }
  return rows;
}

/** The changes that turn `before` into `after`. Neither tree is written to, and the changes hold parts of `after`. */
export function difference(before: JsonGroup, after: JsonGroup, options: DifferenceOptions = {}): Change[] {
  const out: Change[] = [];
  const byId = options.rows !== false;
  // The path to where the walk is, and what its steps take when written, a comma after each.
  const trail: Step[] = [];
  let trailSize = 0;
  const stepSize = (step: Step): number => typeof step === 'number' ? String(step).length : step.length + 2;
  const down = (step: Step): void => { trail.push(step); trailSize += stepSize(step) + 1; };
  const up = (): void => { trailSize -= stepSize(trail.pop() as Step) + 1; };
  const pathSize = (): number => trailSize === 0 ? 2 : trailSize + 1;
  const placeSize = (next: Step | undefined): number => next === undefined ? 0 : 10 + stepSize(next);

  // Each of these adds one change at the path the walk is at, and answers its written size.
  const set = (node: Json, next?: Step): number => {
    out.push(next === undefined ? { path: [...trail], set: node } : { path: [...trail], set: node, before: next });
    return 16 + pathSize() + weigh(node, Infinity) + placeSize(next);
  };
  const remove = (): number => {
    out.push({ path: [...trail], remove: true });
    return 23 + pathSize();
  };
  const move = (next: Step | undefined): number => {
    out.push(next === undefined ? { path: [...trail], move: true } : { path: [...trail], move: true, before: next });
    return 21 + pathSize() + placeSize(next);
  };
  const insert = (nodes: readonly Json[], next: Step | undefined): number => {
    out.push(next === undefined ? { path: [...trail], insert: nodes } : { path: [...trail], insert: nodes, before: next });
    return 19 + pathSize() + weigh(nodes, Infinity) + placeSize(next);
  };

  /** Keeps the changes made since `mark` under the node at the path, or puts one `set` of the whole node in their place where that is smaller. */
  const settle = (node: Json, mark: number, size: number): number => {
    if (out.length === mark) return 0;
    const whole = 16 + pathSize();
    if (whole >= size) return size;
    const weight = weigh(node, size - whole);
    if (whole + weight >= size) return size;
    out.length = mark;
    out.push({ path: [...trail], set: node });
    return whole + weight;
  };

  const text = (a: string, b: string): number => {
    if (a.length > 3 && b.length > a.length && b.startsWith(a)) {
      const added = b.slice(a.length);
      // A text that is cut between the halves of a surrogate pair is not a string, so such a growth is a set.
      if (wellFormed(added)) {
        out.push({ path: [...trail], append: added });
        return 21 + pathSize() + added.length;
      }
    }
    return set(b);
  };

  /** A field's value: a text compared for its growth, anything else whole. */
  const datum = (a: Json | undefined, b: Json): number => {
    if (a !== undefined && same(a, b)) return 0;
    return typeof a === 'string' && typeof b === 'string' ? text(a, b) : set(b);
  };

  /**
   * A node's own fields, or a record's members, each named with `$`. Fields this version does not know keep the
   * order they were written in: those that stay, then those that come. Any other order takes the whole node.
   */
  const fields = (a: JsonGroup, b: JsonGroup, known: readonly string[], skip: readonly string[]): number => {
    const was = namesOf(a).filter(name => name !== MARK && !skip.includes(name));
    const now = namesOf(b).filter(name => name !== MARK && !skip.includes(name));
    const inA = new Set(was);
    const inB = new Set(now);
    const unknown = (name: string): boolean => !known.includes(name);
    const expected = [...was.filter(name => unknown(name) && inB.has(name)), ...now.filter(name => unknown(name) && !inA.has(name))];
    const others = now.filter(unknown);
    for (let index = 0; index < others.length; index++) if (others[index] !== expected[index]) return set(b);
    let size = 0;
    for (const name of was) {
      if (inB.has(name)) continue;
      down(`$${name}`);
      size += remove();
      up();
    }
    for (const name of now) {
      down(`$${name}`);
      size += datum(memberOf(a, name), memberOf(b, name) as Json);
      up();
    }
    return size;
  };

  /** A group's members, each named by its key. */
  const members = (a: JsonGroup, b: JsonGroup): number => {
    const was = namesOf(a);
    const now = namesOf(b);
    let alike = was.length === now.length;
    for (let index = 0; alike && index < now.length; index++) alike = was[index] === now[index];
    let size = 0;
    if (alike) {
      for (const name of now) {
        down(name);
        size += walk(a[name] as Json, b[name] as Json);
        up();
      }
      return size;
    }
    const inA = new Set(was);
    const inB = new Set(now);
    for (const name of was) {
      if (inB.has(name)) continue;
      down(name);
      size += remove();
      up();
    }
    // The keys that stay, in the order they had, as their places in the order they get. A longest rising run of them stays put.
    const place = new Map<string, number>();
    for (let index = 0; index < now.length; index++) place.set(now[index] as string, index);
    const kept: number[] = [];
    for (const name of was) {
      const to = place.get(name);
      if (to !== undefined) kept.push(to);
    }
    const stay = longestRising(kept);
    // New keys at the end are added there, in order, and need no neighbour.
    let end = now.length;
    while (end > 0 && !inA.has(now[end - 1] as string)) end--;
    for (let index = end; index < now.length; index++) {
      const name = now[index] as string;
      down(name);
      size += set(memberOf(b, name) as Json);
      up();
    }
    // The rest from the end towards the start, so that the neighbour each goes in front of is already in its place.
    let next: string | undefined = end < now.length ? now[end] as string : undefined;
    for (let index = end - 1; index >= 0; index--) {
      const name = now[index] as string;
      if (!inA.has(name)) {
        down(name);
        size += set(memberOf(b, name) as Json, next);
        up();
      } else if (!stay.has(index)) {
        down(name);
        size += move(next);
        up();
      }
      next = name;
    }
    for (const name of now) {
      if (!inA.has(name)) continue;
      down(name);
      size += walk(memberOf(a, name) as Json, memberOf(b, name) as Json);
      up();
    }
    return size;
  };

  /**
   * A named part's members: its own named with `$`, the app's by their keys. Members that keep their order are
   * compared one by one, and new ones may come at the end; any other change of order takes the whole part.
   */
  const part = (a: JsonGroup, b: JsonGroup, mark: string): number => {
    const was = namesOf(a).filter(name => name !== MARK);
    const now = namesOf(b).filter(name => name !== MARK);
    const inA = new Set(was);
    const inB = new Set(now);
    const stays = was.filter(name => inB.has(name));
    const kept = now.filter(name => inA.has(name));
    for (let index = 0; index < kept.length; index++) if (kept[index] !== stays[index]) return set(b);
    let end = now.length;
    while (end > 0 && !inA.has(now[end - 1] as string)) end--;
    if (end !== kept.length) return set(b);
    const step = (name: string): string => isOwnMember(mark, name) ? `$${name}` : name;
    let size = 0;
    for (const name of was) {
      if (inB.has(name)) continue;
      down(step(name));
      size += remove();
      up();
    }
    for (const name of now) {
      const old = memberOf(a, name);
      const value = memberOf(b, name) as Json;
      down(step(name));
      // An own member that holds data is compared whole, or for a text's growth; one that holds nodes or records, as such.
      if (old === undefined) size += set(value);
      else size += !holdsData(mark, name) && (markOf(value) !== undefined || isList(value)) ? walk(old, value) : datum(old, value);
      up();
    }
    return size;
  };

  const rows = (a: JsonList, b: JsonList, was: Map<string, number>, now: Map<string, number>): number => {
    let size = 0;
    let alike = a.length === b.length;
    if (alike) {
      let index = 0;
      for (const id of now.keys()) {
        if (was.get(id) !== index++) {
          alike = false;
          break;
        }
      }
    }
    if (!alike) {
      for (const id of was.keys()) {
        if (now.has(id)) continue;
        down(id);
        size += remove();
        up();
      }
      const kept: number[] = [];
      for (const id of was.keys()) {
        const to = now.get(id);
        if (to !== undefined) kept.push(to);
      }
      const stay = longestRising(kept);
      // From the end towards the start: rows that came are gathered and inserted together in front of the row after them.
      let batch: Json[] = [];
      let next: string | undefined;
      for (let index = b.length - 1; index >= -1; index--) {
        const row = index >= 0 ? b[index] as JsonGroup : undefined;
        const id = row === undefined ? undefined : memberOf(row, 'id') as string;
        if (row !== undefined && id !== undefined && !was.has(id)) {
          batch.push(row);
          continue;
        }
        if (batch.length > 0) {
          batch.reverse();
          size += insert(batch, next);
          next = memberOf(batch[0] as JsonGroup, 'id') as string;
          batch = [];
        }
        if (id === undefined) break;
        if (!stay.has(index)) {
          down(id);
          size += move(next);
          up();
        }
        next = id;
      }
    }
    for (const [id, to] of now) {
      const from = was.get(id);
      if (from === undefined) continue;
      down(id);
      size += walk(a[from] as Json, b[to] as Json);
      up();
    }
    return size;
  };

  const positions = (a: JsonList, b: JsonList): number => {
    let size = 0;
    if (a.length === b.length) {
      for (let index = 0; index < b.length; index++) {
        down(index);
        size += walk(a[index] as Json, b[index] as Json);
        up();
      }
      return size;
    }
    // What the two lists share at the start and at the end stays, and what lies between is compared item by item.
    const least = Math.min(a.length, b.length);
    let head = 0;
    while (head < least && same(a[head] as Json, b[head] as Json)) head++;
    let tail = 0;
    while (tail < least - head && same(a[a.length - 1 - tail] as Json, b[b.length - 1 - tail] as Json)) tail++;
    const gone = a.length - head - tail;
    const come = b.length - head - tail;
    const both = Math.min(gone, come);
    for (let index = head; index < head + both; index++) {
      down(index);
      size += walk(a[index] as Json, b[index] as Json);
      up();
    }
    // A position in `before` counts the list before the change: here it is still as long as it was.
    if (come > gone) size += insert(b.slice(head + both, head + come), tail > 0 ? head + both : undefined);
    for (let count = gone - both; count > 0; count--) {
      down(head + both);
      size += remove();
      up();
    }
    return size;
  };

  const lists = (a: JsonList, b: JsonList): number => {
    if (byId) {
      const was = rowsOf(a);
      const now = was === undefined ? undefined : rowsOf(b);
      if (was !== undefined && now !== undefined) return rows(a, b, was, now);
    }
    return positions(a, b);
  };

  /** Adds the changes that turn `a` into `b` at the path the walk is at, and answers their written size. */
  function walk(a: Json, b: Json): number {
    if (a === b) return 0;
    if (typeof a === 'string' && typeof b === 'string') return text(a, b);
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return set(b);
    const mark = out.length;
    if (isList(a) || isList(b)) return isList(a) && isList(b) ? settle(b, mark, lists(a, b)) : set(b);
    const kind = markOf(a);
    if (kind !== markOf(b) || memberOf(a, MARK) !== memberOf(b, MARK)) return set(b);
    switch (kind) {
      case undefined:
        // A record of a part's own list, a conversation's message: its members are the protocol's.
        return settle(b, mark, fields(a, b, [], []));
      case 'action': case 'value':
        return settle(b, mark, fields(a, b, kind === 'action' ? FIELDS : NODE_FIELDS.value as readonly string[], []));
      case 'group': {
        const inA = memberOf(a, 'members');
        const inB = memberOf(b, 'members');
        if (!isObject(inA) || !isObject(inB)) return set(b);
        return settle(b, mark, fields(a, b, NODE_FIELDS.group as readonly string[], ['members']) + members(inA, inB));
      }
      case 'list': {
        const inA = memberOf(a, 'items');
        const inB = memberOf(b, 'items');
        if (!isList(inA) || !isList(inB)) return set(b);
        return settle(b, mark, fields(a, b, NODE_FIELDS.list as readonly string[], ['items']) + lists(inA, inB));
      }
      default:
        return settle(b, mark, part(a, b, kind));
    }
  }

  walk(before, after);
  return out;
}
