import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callOf, toolsOf, type JsonGroup } from '../src/index.ts';
import { orderText } from './helpers.ts';

const DOTS = { longest: 128, dot: true } as const;
const order = (): JsonGroup => ({ ...(JSON.parse(orderText()) as JsonGroup), cancel: { $: 'action', description: 'Cancels it.', effect: 'destroy' } });

test('each action of a scene is a tool, an action in a row taking the row\'s id beside its own arguments', () => {
  const { tools, untooled } = toolsOf(order(), DOTS);
  assert.deepEqual(untooled, []);
  assert.deepEqual(tools.map(tool => tool.name), ['items.remove', 'add', 'pay', 'cancel']);
  const [remove, add, , cancel] = tools;
  assert.deepEqual(remove, {
    name: 'items.remove',
    title: 'items remove',
    description: 'Takes this item out of the order.',
    inputSchema: { type: 'object', properties: { _id: { type: 'string', description: 'The id of a row of items.' } }, required: ['_id'], additionalProperties: false },
    steps: ['items', null, 'remove'],
  });
  assert.equal(add?.title, 'Add an item');
  assert.deepEqual(add?.inputSchema, {
    type: 'object',
    properties: { name: { type: 'string', minLength: 1 }, quantity: { type: 'integer', minimum: 1 } },
    required: ['name'],
  });
  assert.equal(cancel?.effect, 'destroy');

  // A row in a row: two ids, in order, alongside the action's own arguments.
  const nested: JsonGroup = { shelves: [{ id: 's1', boxes: [{ id: 'b1', move: { $: 'action', description: 'Moves it.', input: { type: 'object', properties: { to: { type: 'string' } }, required: ['to'] } } }] }] };
  const [move] = toolsOf(nested, DOTS).tools;
  assert.equal(move?.name, 'shelves.boxes.move');
  assert.deepEqual(move?.inputSchema.required, ['_id', '_id2', 'to']);
  assert.deepEqual(Object.keys(move?.inputSchema.properties as JsonGroup), ['_id', '_id2', 'to']);
});

test('rows that differ make no tool, and a name that cannot be kept is marked the same each time and never twice', () => {
  const differ: JsonGroup = {
    items: [
      { id: 'a', remove: { $: 'action', description: 'Removes.' } },
      { id: 'b', remove: { $: 'action', description: 'Removes.', effect: 'destroy' } },
    ],
    empty: [],
    note: { $: 'action', description: 'Notes.' },
  };
  const found = toolsOf(differ, DOTS);
  assert.deepEqual(found.tools.map(tool => tool.name), ['note']);
  assert.deepEqual(found.untooled, [['items', 'remove']]);

  // A key with a letter a name may not hold, and one that is too long, are marked from the whole path.
  const marked: JsonGroup = { 'éclair': { $: 'action', description: 'Bakes.' }, ['a'.repeat(140)]: { $: 'action', description: 'Long.' } };
  const first = toolsOf(marked, DOTS).tools.map(tool => tool.name);
  assert.deepEqual(toolsOf(marked, DOTS).tools.map(tool => tool.name), first);
  assert.match(first[0] as string, /^_clair_[0-9a-z]{6}$/);
  assert.equal((first[1] as string).length, 128);
  assert.match(first[1] as string, /^a{121}_[0-9a-z]{6}$/);

  // Two paths that come out as one name are told apart. Without dots, the keys are joined by `_`.
  const alike: JsonGroup = { a: { b: { $: 'action', description: 'One.' } }, a_b: { $: 'action', description: 'Two.' } };
  const plain = toolsOf(alike, { longest: 40, dot: false }).tools.map(tool => tool.name);
  assert.equal(plain[0], 'a_b');
  assert.match(plain[1] as string, /^a_b_[0-9a-z]{6}$/);
  assert.deepEqual(toolsOf(alike, DOTS).tools.map(tool => tool.name), ['a.b', 'a_b']);
});

test('a call of a tool is an act at the path with the rows\' ids put in, and the action\'s own arguments alone', () => {
  const nested: JsonGroup = { shelves: [{ id: 's1', boxes: [{ id: 'b1', move: { $: 'action', description: 'Moves it.' } }] }] };
  const [move] = toolsOf(nested, DOTS).tools;
  assert.ok(move !== undefined);
  assert.deepEqual(callOf(move, { _id: 's1', _id2: 'b1', to: 'top' }), { path: ['shelves', 's1', 'boxes', 'b1', 'move'], input: { to: 'top' } });
  assert.equal(callOf(move, { _id: 's1' }), undefined);
  assert.equal(callOf(move, { _id: '', _id2: 'b1' }), undefined);
  const [, add] = toolsOf(order(), DOTS).tools;
  assert.deepEqual(callOf(add as never, { name: 'Tea' }), { path: ['add'], input: { name: 'Tea' } });
});
