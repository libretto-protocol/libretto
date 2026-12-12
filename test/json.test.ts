import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, keysOf, kindOf, partName, readJson, same, type Json, type JsonGroup } from '../src/index.ts';

test('a tree in the written form is looked at with its marks read and its escape taken off', () => {
  const read = readJson('{"$$ref":1,"$$":2,"go":{"$":"action"},"desk":{"$":"conversation","messages":[],"$$x":null}}');
  assert.ok(read.ok);
  const tree = read.value as JsonGroup;
  assert.deepEqual(keysOf(tree), ['$ref', '$', 'go', 'desk']);
  assert.equal(get(tree, '$ref'), 1);
  assert.equal(get(tree, '$'), 2);
  assert.equal(get(tree, 'constructor'), undefined);
  assert.deepEqual([tree, 1, 'a', null, [], get(tree, 'go'), get(tree, 'desk')].map(node => kindOf(node as Json)), ['group', 'number', 'string', 'null', 'list', 'action', 'part']);
  assert.equal(partName(get(tree, 'desk') as Json), 'conversation');
  assert.equal(partName(get(tree, 'go') as Json), undefined);
  assert.deepEqual(keysOf(get(tree, 'desk') as JsonGroup), ['messages', '$x']);
  // Two trees are the same only with their members in the same order.
  assert.ok(same({ a: 1, b: [{ c: null }] }, { a: 1, b: [{ c: null }] }));
  assert.ok(!same({ a: 1, b: 2 }, { b: 2, a: 1 }));
});

test('text that is not JSON is answered with a sentence', () => {
  for (const text of ['', '{"a":}']) {
    const read = readJson(text);
    assert.ok(!read.ok, text);
    assert.match(read.sentence, /^The text is not JSON\. /);
  }
});
