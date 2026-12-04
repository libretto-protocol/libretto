import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionAt, actions, at, get, type Json, type JsonObject, type Path } from '../src/index.ts';
import { orderText } from './helpers.ts';

const tree: JsonObject = {
  ...(JSON.parse(orderText()) as JsonObject),
  $$ref: { deep: [10, 20] },
  twins: [{ id: 't', n: 1 }, { id: 't', n: 2 }],
};

test('a path finds what its steps name, and nothing where they name nothing', () => {
  const rows: Array<[Path, Json | undefined]> = [
    [[], tree],
    [['order', 'status'], 'paid'],
    [['customer', 'to'], '/customers/7'],
    [['items', 'b7', 'name'], 'Teapot'],
    [['items', 1, 'name'], 'Teapot'],
    [['pay', 'off'], 'The order is already paid.'],
    [['$ref', 'deep', 1], 20],
    [['items', 'zz'], undefined],
    [['items', 2], undefined],
    [['order', 0], undefined],
    // A string step is a row's id, and only a list of rows has rows.
    [['$ref', 'deep', '1'], undefined],
    [['twins', 't'], undefined],
    // A field is a path's last step.
    [['add', 'input', 'type'], undefined],
    // A step is a key as the app gave it, and never something a JavaScript object has of its own.
    [['$'], undefined],
    [['order', 'constructor'], undefined],
    [['order', '__proto__'], undefined],
  ];
  for (const [path, found] of rows) assert.deepEqual(at(tree, path), found, JSON.stringify(path));
});

test('a tree\'s actions are listed with their names, each row by its id', () => {
  const listed = actions({ ...tree, loose: [{ go: { $: 'action' } }] });
  assert.deepEqual(listed.map(each => each.path), [['items', 'a1', 'remove'], ['items', 'b7', 'remove'], ['add'], ['pay']]);
  assert.equal(get((listed[3] as { action: JsonObject }).action, 'off'), 'The order is already paid.');
  assert.equal(actionAt(tree, ['items', 'b7', 'remove']), (listed[1] as { action: JsonObject }).action);
  assert.equal(actionAt(tree, ['items', 1, 'remove']), undefined);
  assert.equal(actionAt(tree, ['order']), undefined);
});
