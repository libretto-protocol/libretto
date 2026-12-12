import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, type Json } from '../src/index.ts';
import { orderText } from './helpers.ts';

test('the order of spec 4.4 fits, and so does data whose keys are not names', () => {
  assert.deepEqual(check(JSON.parse(orderText()) as Json), []);
  assert.deepEqual(check({ 2024: 1, 'a b': { $$ref: [1, { id: 'x' }, { id: 'x' }] } }), []);
});

test('each way a tree does not fit is said in one sentence that names the path', () => {
  const go = { $: 'action' };
  const rows: Array<[Json, RegExp]> = [
    [{ '1x': go }, /^At \["1x"\]: This key leads to an action, so it must be a name/],
    [{ a: { $$b: { $: 'link', to: '/' } } }, /^At \["a","\$b"\]: This key leads to a named part, so it must be a name/],
    [{ 'a b': { c: [{ id: 'r', go }] } }, /^At \["a b"\]: This key leads to an action/],
    [{ list: [{ id: 'a', go }, 5] }, /^At \["list",1\]: This list holds an action, so each of its items must be a row/],
    [{ list: [go] }, /^At \["list",0\]: This list holds an action, so each of its items must be a row/],
    [{ list: [{ id: '', go }] }, /^At \["list",0\]: .* a row's `id` is a string that is not empty\./],
    [{ list: [{ id: 'a', go }, { id: 'a' }] }, /^At \["list",1\]: This row has the `id` "a", which the item at 0 /],
    [{ n: [1, Infinity] }, /^At \["n",1\]: A number must be finite\./],
    [{ s: 'a\ud800' }, /^At \["s"\]: A string must not hold half of a surrogate pair\./],
    [{ 'k\udc00': 1 }, /A key must not hold half of a surrogate pair\./],
    [{ p: { $: 'gauge' } }, /^At \["p"\]: A named part is one of /],
    [{ p: { $: 5 } }, /^At \["p"\]: The member `\$` /],
    [{ go: { $: 'action', effect: 'undo' } }, /^At \["go","effect"\]: An action's `effect` is "read" or "destroy"\./],
    [{ go: { $: 'action', input: { type: 'string' } } }, /^At \["go","input"\]: .* its `type` must be "object"\./],
    [{ go: { $: 'action', title: 5 } }, /^At \["go","title"\]: An action's `title` is a string\./],
    [{ go: { $: 'action', off: '' } }, /^At \["go","off"\]: An action's `off` is a sentence, never an empty string\./],
    [{ $: 'conversation', messages: [] }, /^At the top: The top of a tree must be a group\./],
  ];
  for (const [tree, sentence] of rows) {
    const failures = check(tree);
    assert.equal(failures.length, 1, `${JSON.stringify(tree)}: ${failures.join(' ')}`);
    assert.match(failures[0] as string, sentence);
  }
});
