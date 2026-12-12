import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply, applyInPlace, writeJson, type Change, type JsonGroup, type Limits } from '../src/index.ts';
import { frozen } from './helpers.ts';

const AB = '{"a":1,"b":2}';
const ABC = '{"a":1,"b":2,"c":3}';
const LIST = '{"l":[1,2,3]}';
const ROWS = '{"r":[{"id":"x","n":1},{"id":"y","n":2}]}';
const GO = '{"go":{"$":"action","description":"Goes.","off":"No."}}';

/** A tree from its text. The texts here hold no key that reads as a whole number, so the engine keeps their order. */
const tree = (text: string): JsonGroup => JSON.parse(text) as JsonGroup;

test('each kind of change does what spec 5.2 says', () => {
  // The tree, the changes, and the tree they give.
  const rows: Array<[string, Change[], string]> = [
    // set
    [AB, [{ path: ['a'], set: 9 }], '{"a":9,"b":2}'],
    [AB, [{ path: ['c'], set: true }], '{"a":1,"b":2,"c":true}'],
    [AB, [{ path: ['c'], set: null, before: 'b' }], '{"a":1,"c":null,"b":2}'],
    [LIST, [{ path: ['l', 1], set: 'two' }], '{"l":[1,"two",3]}'],
    [ROWS, [{ path: ['r', 'y'], set: { id: 'y', n: 20 } }], '{"r":[{"id":"x","n":1},{"id":"y","n":20}]}'],
    [ROWS, [{ path: ['r', 'y', 'n'], set: 5 }], '{"r":[{"id":"x","n":1},{"id":"y","n":5}]}'],
    [AB, [{ path: [], set: { z: 1 } }, { path: ['z'], set: 2 }], '{"z":2}'],
    // a field of an action: set in place, added where it is written, removed, and a sentence that grows
    [GO, [{ path: ['go', 'off'], set: 'Never.' }], '{"go":{"$":"action","description":"Goes.","off":"Never."}}'],
    [GO, [{ path: ['go', 'title'], set: 'Go' }], '{"go":{"$":"action","title":"Go","description":"Goes.","off":"No."}}'],
    [GO, [{ path: ['go', 'off'], remove: true }], '{"go":{"$":"action","description":"Goes."}}'],
    [GO, [{ path: ['go', 'off'], append: ' Later.' }], '{"go":{"$":"action","description":"Goes.","off":"No. Later."}}'],
    // remove
    [AB, [{ path: ['a'], remove: true }], '{"b":2}'],
    [LIST, [{ path: ['l', 0], remove: true }], '{"l":[2,3]}'],
    [ROWS, [{ path: ['r', 'x'], remove: true }], '{"r":[{"id":"y","n":2}]}'],
    // insert
    [LIST, [{ path: ['l'], insert: [4, 5] }], '{"l":[1,2,3,4,5]}'],
    [LIST, [{ path: ['l'], insert: [8, 9], before: 1 }], '{"l":[1,8,9,2,3]}'],
    [ROWS, [{ path: ['r'], insert: [{ id: 'z', n: 3 }], before: 'y' }], '{"r":[{"id":"x","n":1},{"id":"z","n":3},{"id":"y","n":2}]}'],
    // append
    ['{"b":{"x":"one"}}', [{ path: ['b', 'x'], append: ' more' }], '{"b":{"x":"one more"}}'],
    // move: to the end, and in front of a neighbour that a position names in the list as it was
    [ABC, [{ path: ['a'], move: true }], '{"b":2,"c":3,"a":1}'],
    [ABC, [{ path: ['c'], move: true, before: 'a' }], '{"c":3,"a":1,"b":2}'],
    [LIST, [{ path: ['l', 0], move: true }], '{"l":[2,3,1]}'],
    [LIST, [{ path: ['l', 0], move: true, before: 2 }], '{"l":[2,1,3]}'],
    [LIST, [{ path: ['l', 2], move: true, before: 0 }], '{"l":[3,1,2]}'],
    [ROWS, [{ path: ['r', 'y'], move: true, before: 'x' }], '{"r":[{"id":"y","n":2},{"id":"x","n":1}]}'],
    // moved and changed in one difference, and a move in front of a key that then moves itself
    [ROWS, [{ path: ['r', 'y'], move: true, before: 'x' }, { path: ['r', 'y', 'n'], set: 5 }], '{"r":[{"id":"y","n":5},{"id":"x","n":1}]}'],
    [ABC, [{ path: ['c'], move: true, before: 'a' }, { path: ['a'], move: true }], '{"c":3,"b":2,"a":1}'],
    // a step is never escaped, and names the member that is written with one more `$`
    ['{"a":1}', [{ path: ['$ref'], set: 1 }], '{"a":1,"$$ref":1}'],
    ['{"a":1,"$$ref":1}', [{ path: ['$ref'], remove: true }], '{"a":1}'],
    // a named part is a group, its mark staying first
    ['{"p":{"$":"link","to":"/a"}}', [{ path: ['p', 'label'], set: 'A', before: 'to' }], '{"p":{"$":"link","label":"A","to":"/a"}}'],
    // a key that reads as a whole number has no place to keep, and goes where a plain object puts it
    ['{"b":1}', [{ path: ['7'], set: 'seven' }], '{"7":"seven","b":1}'],
    ['{"b":1,"c":2}', [{ path: ['7'], set: 'seven', before: 'c' }, { path: ['b'], move: true }], '{"7":"seven","c":2,"b":1}'],
  ];
  for (const [text, changes, expected] of rows) {
    const applied = apply(tree(text), changes);
    assert.ok(applied.ok, `${text} ${JSON.stringify(changes)}: ${applied.ok ? '' : applied.sentence}`);
    assert.equal(writeJson(applied.value), expected, `${text} ${JSON.stringify(changes)}`);
    // The form that writes into the tree it is given says the same, and never writes to the changes.
    const inPlace = applyInPlace(tree(text), frozen(JSON.parse(JSON.stringify(changes)) as Change[]));
    assert.ok(inPlace.ok && writeJson(inPlace.value) === expected, `in place: ${text} ${JSON.stringify(changes)}`);
  }
});

test('a change that does not fit is said so, and the tree is as it was', () => {
  const INPUT = '{"go":{"$":"action","input":{"type":"object"}}}';
  // The tree, the changes, which change does not fit, and the caller's limits where it sets any.
  const rows: Array<[string, unknown[], number, Limits?]> = [
    // a path that names nothing, or something of the wrong kind
    [AB, [{ path: ['x', 'y'], set: 1 }], 0],
    [AB, [{ path: ['x'], remove: true }], 0],
    [AB, [{ path: ['a'], append: 'x' }], 0],
    [AB, [{ path: ['a'], insert: [1] }], 0],
    [AB, [{ path: ['a', 'b'], set: 1 }], 0],
    [AB, [{ path: ['a', 0], set: 1 }], 0],
    [AB, [{ path: ['constructor'], remove: true }], 0],
    [AB, [{ path: ['__proto__', 'x'], set: 1 }], 0],
    [LIST, [{ path: ['l', 3], set: 4 }], 0],
    [LIST, [{ path: ['l', 'x'], remove: true }], 0],
    [LIST, [{ path: ['l', -1], remove: true }], 0],
    [LIST, [{ path: ['l', 1.5], remove: true }], 0],
    [LIST, [{ path: 'l', set: 1 }], 0],
    [ROWS, [{ path: ['r', 'q'], move: true }], 0],
    [ROWS, [{ path: ['r', 'x'], move: true, before: 'q' }], 0],
    [ROWS, [{ path: ['r', 'y'], set: { id: 'q' } }], 0],
    [ROWS, [{ path: ['r'], insert: [{ id: 'z' }], before: 'q' }], 0],
    // no path goes inside a field of an action, and a field has no place
    [INPUT, [{ path: ['go', 'input', 'type'], set: 'x' }], 0],
    [INPUT, [{ path: ['go', 'input'], move: true }], 0],
    [INPUT, [{ path: ['go', 'title'], set: 'Go', before: 'input' }], 0],
    // `before`
    [AB, [{ path: ['a'], set: 2, before: 'b' }], 0],
    [AB, [{ path: ['c'], set: 1, before: 'zz' }], 0],
    [AB, [{ path: ['a'], move: true, before: 'a' }], 0],
    [AB, [{ path: ['a'], remove: true, before: 'b' }], 0],
    [LIST, [{ path: ['l', 0], move: true, before: 0 }], 0],
    [LIST, [{ path: ['l'], insert: [4], before: 3 }], 0],
    // not one kind
    [AB, [{ path: ['a'] }], 0],
    [AB, [{ path: ['a'], set: 1, remove: true }], 0],
    [AB, [{ path: ['a'], splice: 1 }], 0],
    [AB, [{ path: ['a'], remove: false }], 0],
    [AB, ['a'], 0],
    // the top of a tree is a group, and only a set names it
    [AB, [{ path: [], remove: true }], 0],
    [AB, [{ path: [], set: [1] }], 0],
    [AB, [{ path: [], set: { $: 'conversation', messages: [] } }], 0],
    // an appended text is a string, and holds no half of a surrogate pair
    ['{"s":"a"}', [{ path: ['s'], append: '\ud83d' }], 0],
    // a later change that does not fit drops the whole difference
    [AB, [{ path: ['a'], set: 2 }, { path: ['zz'], remove: true }], 1],
    // the caller's limits
    [AB, [{ path: ['a'], set: 2 }, { path: ['b'], set: 3 }], 0, { changes: 1 }],
    [ROWS, [{ path: ['r', 'x', 'n'], set: 2 }], 0, { steps: 2 }],
    [AB, [{ path: ['long'], set: 2 }], 0, { stepLength: 3 }],
  ];
  for (const [text, changes, failing, limits] of rows) {
    const given = tree(text);
    const applied = apply(given, changes as Change[], limits);
    assert.ok(!applied.ok, `${text} ${JSON.stringify(changes)}`);
    if (limits?.changes === undefined) assert.ok(applied.sentence.startsWith(`Change ${failing} does not fit: `), applied.sentence);
    assert.equal(JSON.stringify(given), text);
  }
});

test('the tree and the changes given are never written to, and what did not change is shared', () => {
  const given = frozen(tree('{"left":{"deep":[1,2]},"right":{"n":1},"rows":[{"id":"x","n":1},{"id":"y","n":2}]}'));
  const changes = frozen<Change[]>([
    { path: ['right', 'n'], set: 2 },
    { path: ['rows'], insert: [{ id: 'z', kept: { a: 1 } }], before: 'y' },
    { path: ['rows', 'z', 'kept', 'a'], set: 2 },
    { path: ['rows', 'x'], move: true },
    { path: ['right'], move: true, before: 'left' },
  ]);
  const applied = apply(given, changes);
  assert.ok(applied.ok, applied.ok ? '' : applied.sentence);
  assert.equal(writeJson(applied.value), '{"right":{"n":2},"left":{"deep":[1,2]},"rows":[{"id":"z","kept":{"a":2}},{"id":"y","n":2},{"id":"x","n":1}]}');
  const now = applied.value as { left: unknown; right: unknown; rows: unknown[] };
  const was = given as unknown as { left: unknown; right: unknown; rows: unknown[] };
  assert.equal(now.left, was.left);
  assert.equal(now.rows[1], was.rows[1]);
  assert.notEqual(now.right, was.right);

  // In place, the tree given is the tree answered, and nothing of it is copied.
  const owned = tree('{"left":{"deep":[1,2]},"right":{"n":1}}') as { readonly left: unknown; readonly right: { readonly n: number } };
  const right = owned.right;
  const written = applyInPlace(owned as unknown as JsonGroup, frozen<Change[]>([{ path: ['right', 'n'], set: 2 }]));
  assert.ok(written.ok && written.value === (owned as unknown));
  assert.equal(owned.right, right);
  assert.equal(right.n, 2);
});

test('the example of spec 5.4 gives the conversation it describes', () => {
  const before = tree('{"debate":{"$":"conversation","messages":[{"id":"m1","speaker":"Ada","text":"Trains.","status":"said"},{"id":"m2","speaker":"Ben","text":"Planes go more","status":"writing"}],"say":{"$":"action","description":"Says a message.","off":"A message is being written."}}}');
  const changes = JSON.parse(`[
    {
      "path": ["debate", "messages"],
      "insert": [{ "id": "m3", "speaker": "Host", "text": "One minute left.", "status": "said" }],
      "before": "m2"
    },
    { "path": ["debate", "messages", "m2", "text"], "append": " places." },
    { "path": ["debate", "messages", "m2", "status"], "set": "said" },
    { "path": ["debate", "say", "off"], "remove": true }
  ]`) as Change[];
  const applied = apply(before, changes);
  assert.ok(applied.ok, applied.ok ? '' : applied.sentence);
  assert.equal(writeJson(applied.value), '{"debate":{"$":"conversation","messages":[{"id":"m1","speaker":"Ada","text":"Trains.","status":"said"},{"id":"m3","speaker":"Host","text":"One minute left.","status":"said"},{"id":"m2","speaker":"Ben","text":"Planes go more places.","status":"said"}],"say":{"$":"action","description":"Says a message."}}}');
});
