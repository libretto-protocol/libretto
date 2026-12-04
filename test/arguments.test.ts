import assert from 'node:assert/strict';
import { test } from 'node:test';
import { covers, fits, type Json, type JsonObject } from '../src/index.ts';

test('each argument a face can draw (spec 3.4) is checked against its schema', () => {
  // An argument's schema, a value, and whether the value fits.
  const rows: Array<[JsonObject, Json, boolean]> = [
    [{ type: 'string' }, 'a', true],
    [{ type: 'string' }, 1, false],
    [{ type: 'string', minLength: 1, maxLength: 1 }, '😀', true],
    [{ type: 'string', minLength: 2 }, '😀', false],
    [{ type: 'string', maxLength: 2 }, 'abc', false],
    [{ type: 'string', format: 'date' }, '2028-02-29', true],
    [{ type: 'string', format: 'date' }, '2026-02-29', false],
    [{ type: 'string', format: 'date-time' }, '2026-12-04T09:30:00Z', true],
    [{ type: 'string', format: 'date-time' }, '2026-12-04 09:30', false],
    [{ type: 'string', format: 'email' }, 'a@b.example', true],
    [{ type: 'string', format: 'email' }, 'nobody', false],
    [{ type: 'string', format: 'uri' }, 'https://example.org/x', true],
    [{ type: 'string', format: 'uri' }, '/x', false],
    [{ type: 'number', minimum: 0, maximum: 1 }, 0.5, true],
    [{ type: 'number', minimum: 0, maximum: 1 }, 2, false],
    [{ type: 'integer' }, 2, true],
    [{ type: 'integer' }, 1.5, false],
    [{ type: 'boolean' }, false, true],
    [{ type: 'boolean' }, 'no', false],
    [{ type: 'string', enum: ['s', 'l'] }, 's', true],
    [{ type: 'string', enum: ['s', 'l'] }, 'm', false],
    [{ oneOf: [{ const: 's', title: 'Small' }, { const: 'l', title: 'Large' }] }, 'l', true],
    [{ oneOf: [{ const: 's', title: 'Small' }, { const: 'l', title: 'Large' }] }, 'm', false],
    [{ type: 'array', items: { type: 'string', enum: ['a', 'b'] }, minItems: 1, maxItems: 2 }, ['a'], true],
    [{ type: 'array', items: { type: 'string', enum: ['a', 'b'] }, minItems: 1, maxItems: 2 }, [], false],
    [{ type: 'array', items: { type: 'string', enum: ['a', 'b'] }, minItems: 1, maxItems: 2 }, ['a', 'b', 'a'], false],
    [{ type: 'array', items: { type: 'string', enum: ['a', 'b'] } }, ['c'], false],
    [{ type: 'array', items: { anyOf: [{ const: 1, title: 'One' }, { const: 2, title: 'Two' }] } }, [1, 2], true],
    [{ type: 'array', items: { anyOf: [{ const: 1, title: 'One' }, { const: 2, title: 'Two' }] } }, [3], false],
  ];
  for (const [schema, value, fitting] of rows) {
    const input = { type: 'object', properties: { value: schema }, required: ['value'] };
    assert.ok(covers(input), JSON.stringify(schema));
    const refusal = fits(input, { value });
    assert.equal(refusal === undefined, fitting, `${JSON.stringify(schema)} ${JSON.stringify(value)}`);
    if (refusal !== undefined) {
      assert.equal(refusal.code, 'invalid');
      assert.equal(typeof refusal.issues?.value, 'string');
    }
  }
});

test('arguments that are missing or not asked for are named, and a schema beyond the list takes a validator', () => {
  const schema = { type: 'object', properties: { name: { type: 'string' }, size: { type: 'integer', minimum: 1 } }, required: ['name'], additionalProperties: false };
  assert.deepEqual(fits(schema, { size: 0, colour: 'red' })?.issues, { name: 'This is needed.', size: 'This must be at least 1.', colour: 'This is not an argument of the action.' });
  // A check may be made with arguments missing, and they are named too.
  assert.deepEqual(fits(schema, undefined)?.issues, { name: 'This is needed.' });
  assert.equal(fits(schema, { name: 'x' }), undefined);
  assert.equal(fits(schema, [1])?.code, 'invalid');
  // An action with no `input` takes no arguments.
  assert.equal(fits(undefined, undefined), undefined);
  assert.equal(fits(undefined, {}), undefined);
  assert.deepEqual(fits(undefined, { x: 1 })?.issues, { x: 'This action takes no arguments.' });
  // Anything beyond the list is not checked here, and is never passed unchecked.
  const beyond = { type: 'object', properties: { name: { type: 'string', pattern: '^a' } } };
  assert.equal(covers(beyond), false);
  assert.throws(() => fits(beyond, { name: 'b' }));
  assert.deepEqual(fits(beyond, { name: 'b' }, () => ({ name: 'It must start with a.' }))?.issues, { name: 'It must start with a.' });
  assert.equal(fits(beyond, { name: 'a' }, () => undefined), undefined);
});
