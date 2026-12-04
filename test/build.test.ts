import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Action, Named, action, fromJson, part, raw, readJson, toJson, write, writeJson, type Built, type BuiltObject, type Json } from '../src/index.ts';
import { builtOrder, orderText } from './helpers.ts';

/** A text read into the written form and then into the built form. */
function built(text: string): Built {
  const read = readJson(text);
  assert.ok(read.ok);
  const back = fromJson(read.value);
  assert.ok(back.ok, back.ok ? '' : back.sentence);
  return back.value;
}

test('a built tree is written as spec section 4 says, and read back as it was built', () => {
  const text = orderText();
  assert.equal(write(builtOrder()), text);
  assert.equal(writeJson(toJson(builtOrder())), text);
  const back = built(text) as BuiltObject;
  assert.ok(back.add instanceof Action);
  assert.ok(back.customer instanceof Named && back.customer.name === 'link');
  assert.equal(write(back), text);
});

test('a key that starts with `$` is escaped, and what an action carries is not', () => {
  const schema = { type: 'object', $defs: { size: { enum: ['s', 'l'] } }, properties: { size: { $ref: '#/$defs/size' } } };
  const tree: BuiltObject = {
    data: { $ref: 1, $: 2, $$: 3, list: [{ $: 4 }] },
    choose: action({ input: schema, output: { $ref: '#/x' }, more: { $future: { $: 1 } } }),
    whole: raw({ kept: { a: 1 } }),
    gauge: part('example.gauge', { $unit: 'bar' }),
  };
  const text = `{"data":{"$$ref":1,"$$":2,"$$$":3,"list":[{"$$":4}]},"choose":{"$":"action","input":${JSON.stringify(schema)},"output":{"$ref":"#/x"},"$$future":{"$":1}},"whole":{"kept":{"a":1}},"gauge":{"$":"example.gauge","$$unit":"bar"}}`;
  assert.equal(write(tree), text);
  assert.equal(writeJson(toJson(tree)), text);
  const back = built(text) as BuiltObject;
  assert.deepEqual(Object.keys(back.data as object), ['$ref', '$', '$$', 'list']);
  const choose = back.choose as Action;
  assert.deepEqual(choose.input, schema);
  assert.deepEqual(choose.more, { $future: { $: 1 } });
  assert.deepEqual(Object.keys((back.gauge as Named).members), ['$unit']);
  assert.equal(write(back), text);
});

test('what cannot be read as a tree is refused with a sentence that names the path', () => {
  const rows: Array<[string, RegExp]> = [
    ['{"a":{"$":5}}', /^At \["a"\]: The member `\$` /],
    ['{"a":1,"$a":2}', /^At the top: The key "a" occurs twice\./],
    ['{"x":[{"$":"action","off":5}]}', /^At \["x",0,"off"\]: An action's `off` is a string\./],
  ];
  for (const [text, sentence] of rows) {
    const back = fromJson(JSON.parse(text) as Json);
    assert.ok(!back.ok, text);
    assert.match(back.sentence, sentence);
  }
  // A mark that a writer did not put first is read all the same.
  const late = built('{"go":{"to":"/x","$":"link"}}') as BuiltObject;
  assert.ok(late.go instanceof Named && late.go.name === 'link');
});
