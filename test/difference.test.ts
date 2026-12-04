import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupOf, nameOf } from '../src/apply.ts';
import { apply, applyInPlace, difference, readJson, same, writeJson, type Change, type Json, type JsonGroup } from '../src/index.ts';

/** A row heavy enough that changing one beside it is smaller than setting the list whole. */
const row = (id: string, more: { readonly [key: string]: Json } = {}): Json => ({ id, text: `The words of row ${id}, long enough to weigh.`, ...more });
const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'].map(word => `${word} ${word} ${word}`);
const BIG = 'A value that is large enough to be worth keeping where it is.';

test('a difference says each change in the smallest kind that fits it', () => {
  // The tree before, the tree after, and the changes that are made.
  const rows: Array<[Json, Json, Change[]]> = [
    // a list of rows, by id: rows that came, a row that went, a row that moved
    [{ r: [row('a'), row('b')] }, { r: [row('a'), row('n'), row('b'), row('m')] }, [{ path: ['r'], insert: [row('m')] }, { path: ['r'], insert: [row('n')], before: 'b' }]],
    [{ r: [row('a'), row('b'), row('c')] }, { r: [row('a'), row('c')] }, [{ path: ['r', 'b'], remove: true }]],
    [{ r: [row('a'), row('b'), row('c')] }, { r: [row('c'), row('a'), row('b')] }, [{ path: ['r', 'c'], move: true, before: 'a' }]],
    [{ r: [row('a'), row('b')] }, { r: [row('a'), row('b', { n: 1 })] }, [{ path: ['r', 'b', 'n'], set: 1 }]],
    // a row that moved and changed in one difference, and a row put in front of a long list, which sends none of the rest
    [{ r: [row('a'), row('b'), row('c')] }, { r: [row('c', { n: 1 }), row('a'), row('b')] }, [{ path: ['r', 'c'], move: true, before: 'a' }, { path: ['r', 'c', 'n'], set: 1 }]],
    [{ r: ['a', 'b', 'c', 'd', 'e'].map(id => row(id)) }, { r: ['n', 'a', 'b', 'c', 'd', 'e'].map(id => row(id)) }, [{ path: ['r'], insert: [row('n')], before: 'a' }]],
    // any other list, by position: grown at the end, grown in the middle, shrunk, changed in place
    [{ l: WORDS.slice(0, 6) }, { l: WORDS.slice(0, 7) }, [{ path: ['l'], insert: [WORDS[6] as string] }]],
    [{ l: WORDS.slice(0, 6) }, { l: [...WORDS.slice(0, 3), 'new', ...WORDS.slice(3, 6)] }, [{ path: ['l'], insert: ['new'], before: 3 }]],
    [{ l: WORDS.slice(0, 6) }, { l: [...WORDS.slice(0, 2), ...WORDS.slice(4, 6)] }, [{ path: ['l', 2], remove: true }, { path: ['l', 2], remove: true }]],
    [{ l: WORDS.slice(0, 6) }, { l: [...WORDS.slice(0, 5), 'other'] }, [{ path: ['l', 5], set: 'other' }]],
    // a text that grew at its end, and one that changed any other way
    [{ t: 'Planes go more' }, { t: 'Planes go more places.' }, [{ path: ['t'], append: ' places.' }]],
    [{ t: 'Planes go more' }, { t: 'Trains go more' }, [{ path: ['t'], set: 'Trains go more' }]],
    // an action that goes off and comes back, by its field
    [{ pay: { $: 'action', description: BIG } }, { pay: { $: 'action', description: BIG, off: 'Paid.' } }, [{ path: ['pay', 'off'], set: 'Paid.' }]],
    [{ pay: { $: 'action', description: BIG, off: 'Paid.' } }, { pay: { $: 'action', description: BIG } }, [{ path: ['pay', 'off'], remove: true }]],
    // a group: a key that came in the middle, one that came at the end, one that moved, one that went
    [{ a: BIG, c: BIG }, { a: BIG, b: 1, c: BIG }, [{ path: ['b'], set: 1, before: 'c' }]],
    [{ a: BIG, c: BIG }, { a: BIG, c: BIG, d: 1 }, [{ path: ['d'], set: 1 }]],
    [{ a: BIG, b: BIG, c: BIG }, { c: BIG, a: BIG, b: BIG }, [{ path: ['c'], move: true, before: 'a' }]],
    [{ a: BIG, b: BIG }, { b: BIG }, [{ path: ['a'], remove: true }]],
    // a key that starts with `$` is a step with no escape
    [{ a: BIG, $$x: 1 }, { a: BIG, $$x: 2 }, [{ path: ['$x'], set: 2 }]],
    // where the changes would be larger than the node, the node is set whole: a row, and the whole tree
    [{ r: [row('a'), { id: 'b', x: 1, y: 2 }] }, { r: [row('a'), { id: 'b', x: 3, y: 4 }] }, [{ path: ['r', 'b'], set: { id: 'b', x: 3, y: 4 } }]],
    [{ a: 1 }, { b: 2 }, [{ path: [], set: { b: 2 } }]],
    // nothing changed
    [{ a: [1, { b: 'c' }] }, { a: [1, { b: 'c' }] }, []],
  ];
  for (const [before, after, expected] of rows) {
    const changes = difference(before as JsonGroup, after as JsonGroup);
    assert.deepEqual(changes, expected, `${JSON.stringify(before)} to ${JSON.stringify(after)}`);
    const applied = apply(before as JsonGroup, changes);
    assert.ok(applied.ok && same(applied.value, after), JSON.stringify(changes));
  }
  // With `rows: false` no item is named by its id.
  const byPosition = difference({ r: [row('a'), row('b'), row('c')] }, { r: [row('c'), row('a'), row('b')] }, { rows: false });
  assert.ok(byPosition.every(change => change.path.every((step, index) => index !== 1 || typeof step === 'number')));
});

/** A source of numbers that is the same on every run: mulberry32 from a seed. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const KEYS = ['a', 'b', 'c', 'd', 'e', '1', '2', '10', '$x', '$', 'id'];
const TEXTS = ['', 'word', 'two words', 'a 😀 and more', 'x'];

/** Trees of every shape the model has, some made anew and some made from another by small edits. */
function maker(random: () => number): { make(depth: number): Json; edit(node: Json, depth: number): Json } {
  let made = 0;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const scalar = (): Json => pick<Json>([null, true, false, 0, 7, -2.5, ...TEXTS]);
  const shuffled = <T>(items: readonly T[]): T[] => {
    const out = [...items];
    for (let index = out.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [out[index], out[other]] = [out[other] as T, out[index] as T];
    }
    return out;
  };
  const members = (depth: number, taken: string[] = []): Array<[string, Json]> => {
    const entries: Array<[string, Json]> = [];
    for (const key of shuffled(KEYS).slice(0, Math.floor(random() * 5))) if (taken.indexOf(key) < 0) entries.push([nameOf(key), make(depth - 1)]);
    return entries;
  };
  const action = (): Json => {
    const entries: Array<[string, Json]> = [['$', 'action']];
    if (random() < 0.5) entries.push(['title', pick(TEXTS)]);
    if (random() < 0.7) entries.push(['description', pick(TEXTS)]);
    if (random() < 0.4) entries.push(['input', { type: 'object', properties: { [pick(KEYS)]: { type: 'string' } } }]);
    if (random() < 0.4) entries.push(['off', pick(TEXTS)]);
    if (random() < 0.2) entries.push(['later', scalar()]);
    return groupOf(entries);
  };
  const aRow = (depth: number): Json => groupOf([['id', `r${made++}`], ...members(depth, ['id'])]);
  function make(depth: number): Json {
    const kind = random();
    if (depth <= 0 || kind < 0.3) return scalar();
    if (kind < 0.45) return Array.from({ length: Math.floor(random() * 5) }, () => make(depth - 1));
    if (kind < 0.6) return Array.from({ length: Math.floor(random() * 5) }, () => aRow(depth));
    if (kind < 0.7) return action();
    if (kind < 0.8) return groupOf([['$', 'example.part'], ...members(depth, ['$'])]);
    return groupOf(members(depth));
  }
  function edit(node: Json, depth: number): Json {
    if (random() < 0.1) return make(depth);
    if (typeof node === 'string') return random() < 0.5 ? node + pick([' more', '😀', '.']) : node;
    if (node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      const items = (node as Json[]).map(item => edit(item, depth - 1));
      if (items.length > 0 && random() < 0.3) items.splice(Math.floor(random() * items.length), 1);
      if (random() < 0.3) items.splice(Math.floor(random() * (items.length + 1)), 0, random() < 0.5 ? aRow(depth) : make(depth - 1));
      if (items.length > 1 && random() < 0.3) items.push(items.splice(Math.floor(random() * items.length), 1)[0] as Json);
      return items;
    }
    const map = new Map(Object.entries(node));
    if (map.get('$') === 'action') return random() < 0.5 ? action() : node;
    let entries: Array<[string, Json]> = [...map].map(([name, member]): [string, Json] => name === '$' || name === 'id' ? [name, member] : [name, edit(member, depth - 1)]);
    const fixed = entries.filter(entry => entry[0] === '$');
    entries = entries.filter(entry => entry[0] !== '$');
    if (entries.length > 0 && random() < 0.3) entries.splice(Math.floor(random() * entries.length), 1);
    if (random() < 0.3) for (const entry of members(depth, entries.map(each => each[0].replace(/^\$/, '')))) entries.splice(Math.floor(random() * (entries.length + 1)), 0, entry);
    if (entries.length > 1 && random() < 0.3) entries.push(entries.splice(Math.floor(random() * entries.length), 1)[0] as [string, Json]);
    return groupOf([...fixed, ...entries]);
  }
  return { make, edit };
}

test('applying the difference of two trees to the first gives the second, order included', () => {
  const random = numbers(20261204);
  const { make, edit } = maker(random);
  const top = (node: Json): JsonGroup => groupOf([['top', node]]);
  for (let round = 0; round < 400; round++) {
    const first = make(4);
    const before = top(first);
    const after = top(round % 4 === 0 ? make(4) : edit(first, 4));
    for (const options of [{}, { rows: false }]) {
      const changes = difference(before, after, options);
      const said = `round ${round}: ${writeJson(before)} to ${writeJson(after)} by ${writeJson(changes as Json)}`;
      const applied = apply(before, changes);
      assert.ok(applied.ok, `${said}: ${applied.ok ? '' : applied.sentence}`);
      assert.equal(writeJson(applied.value), writeJson(after), said);
      // The same through text, as a reader gets a tree and a difference.
      const carriedTree = readJson(writeJson(before));
      const carriedChanges = readJson(writeJson(changes as Json));
      assert.ok(carriedTree.ok && carriedChanges.ok, said);
      const again = applyInPlace(carriedTree.value as JsonGroup, carriedChanges.value as Change[]);
      assert.ok(again.ok && same(again.value, after), said);
    }
  }
});
