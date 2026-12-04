import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply, difference, same, view, viewProblem, type Json, type JsonGroup } from '../src/index.ts';
import { orderText } from './helpers.ts';

const order = (): JsonGroup => JSON.parse(orderText()) as JsonGroup;
const rows = (...ids: string[]): Json[] => ids.map(id => ({ id, text: `line ${id}` }));

test('a part holds only the way down, and the part whole', () => {
  const tree = order();
  const teapot = (tree.items as Json[])[1] as JsonGroup;

  const row = view(tree, { part: ['items', 'b7'] });
  assert.ok(row.ok);
  assert.deepEqual(row.value, { tree: { items: [teapot] }, cut: [] });
  // The part itself is the scene's own object, not a copy.
  assert.equal((row.value.tree.items as Json[])[0], teapot);

  // A row on the way keeps its `id`, and a named part on the way keeps its name.
  const name = view(tree, { part: ['items', 'b7', 'name'] });
  assert.ok(name.ok);
  assert.deepEqual(name.value.tree, { items: [{ id: 'b7', name: 'Teapot' }] });
  const customer = view(tree, { part: ['customer', 'name'] });
  assert.ok(customer.ok);
  assert.deepEqual(customer.value.tree, { customer: { $: 'link', name: 'A. Reader' } });

  // With no part and no last, the view is the scene.
  const whole = view(tree, {});
  assert.ok(whole.ok);
  assert.equal(whole.value.tree, tree);
});

test('last keeps the last rows of a long list of rows and says how many it has', () => {
  const tree: JsonGroup = {
    log: rows('1', '2', '3', '4', '5'),
    few: rows('a'),
    plain: [1, 2, 3, 4],
    outer: [{ id: 'r', inner: rows('x', 'y', 'z') }],
  };
  const made = view(tree, { last: 2 });
  assert.ok(made.ok);
  assert.deepEqual(made.value.tree, {
    log: rows('4', '5'),
    few: rows('a'),
    plain: [1, 2, 3, 4],
    outer: [{ id: 'r', inner: rows('y', 'z') }],
  });
  assert.deepEqual(made.value.cut, [{ path: ['log'], count: 5 }, { path: ['outer', 'r', 'inner'], count: 3 }]);
  // A list that is short enough, and one that is not a list of rows, are the scene's own.
  assert.equal(made.value.tree.few, tree.few);
  assert.equal(made.value.tree.plain, tree.plain);
});

test('a part that names nothing or goes into an action is refused, and a request that is not a view\'s is said', () => {
  const tree = order();
  assert.deepEqual(view(tree, { part: ['nothing'] }), { ok: false, sentence: 'Nothing is at ["nothing"] now.' });
  assert.deepEqual(view(tree, { part: ['items', 'zz'] }), { ok: false, sentence: 'Nothing is at ["items","zz"] now.' });
  assert.deepEqual(view(tree, { part: ['add', 'title'] }), { ok: false, sentence: 'Nothing is at ["add","title"] now.' });

  assert.equal(viewProblem({}), undefined);
  assert.equal(viewProblem({ part: [], last: 1 }), undefined);
  assert.equal(viewProblem({ part: 'items' } as never), 'A `part` is a path: a list of strings.');
  assert.equal(viewProblem({ part: ['items', 0] }), 'A `part` is a path of strings: a key, or the `id` of a row.');
  for (const last of [0, -1, 1.5, '2']) assert.equal(viewProblem({ last } as never), 'A `last` is a whole number above zero.');
});

test('a difference between two views, applied to the first, gives the second', () => {
  const before: JsonGroup = { note: 'a', log: rows('1', '2', '3', '4', '5') };
  const after: JsonGroup = { note: 'b', log: rows('2', '3', '4', '5', '6') };
  const first = view(before, { part: ['log'], last: 2 });
  const second = view(after, { part: ['log'], last: 2 });
  assert.ok(first.ok && second.ok);
  assert.deepEqual(first.value.tree, { log: rows('4', '5') });
  assert.deepEqual(second.value.tree, { log: rows('5', '6') });

  const changes = difference(first.value.tree, second.value.tree);
  const applied = apply(first.value.tree, changes);
  assert.ok(applied.ok && same(applied.value, second.value.tree));
  // Nothing names a row the reader was never sent, or anything outside the view.
  assert.ok(changes.length > 0);
  for (const change of changes) for (const step of change.path) assert.ok(['1', '2', '3', 'note'].indexOf(String(step)) < 0, JSON.stringify(change));
});
