import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillTemplate, fitsMap, keyOfPath, matchPath, plainOf, sceneOf, stepsOfKey, type JsonGroup } from '../src/index.ts';
import { MAP } from './map-fixture.ts';

test('the plain form leaves out actions and marks, gives back escaped keys, and writes a link\'s to as href', () => {
  const tree: JsonGroup = {
    order: { number: 42, $$ref: 'kept' },
    customer: { $: 'link', to: '/customers/7', name: 'A. Reader' },
    items: [{ id: 'a1', name: 'Tea', remove: { $: 'action', description: 'Removes.' } }],
    desk: { $: 'conversation', messages: [{ id: 'm1', text: 'Hi', status: 'said' }], say: { $: 'action', description: 'Says.' } },
    pay: { $: 'action', description: 'Pays.', off: 'Paid.' },
  };
  assert.deepEqual(plainOf(tree), {
    order: { number: 42, $ref: 'kept' },
    customer: { href: '/customers/7', name: 'A. Reader' },
    items: [{ id: 'a1', name: 'Tea' }],
    desk: { messages: [{ id: 'm1', text: 'Hi', status: 'said' }] },
  });
});

test('a template is matched and filled, a scene found by its address, and an action\'s key made and read', () => {
  assert.deepEqual(matchPath('/orders/{number}', '/orders/42'), { number: '42' });
  assert.deepEqual(matchPath('/orders/{number}', '/orders/a%20b'), { number: 'a b' });
  assert.equal(matchPath('/orders/{number}', '/orders/'), undefined);
  assert.equal(matchPath('/orders/{number}', '/orders/42/pay'), undefined);
  assert.equal(matchPath('/orders', '/order'), undefined);
  assert.equal(fillTemplate('/orders/{number}/items/{id}', { number: '42', id: 'a b' }), '/orders/42/items/a%20b');

  assert.equal(sceneOf(MAP, '/items/b?view=all')?.template, '/items/{id}');
  assert.deepEqual(sceneOf(MAP, '/items/b')?.params, { id: 'b' });
  assert.equal(sceneOf(MAP, '/nothing'), undefined);

  assert.deepEqual(stepsOfKey('items[].remove'), ['items', null, 'remove']);
  assert.deepEqual(stepsOfKey('shelves[].boxes[].move'), ['shelves', null, 'boxes', null, 'move']);
  assert.equal(keyOfPath({ shelves: [{ id: 's', boxes: [{ id: 'b' }] }] }, ['shelves', 's', 'boxes', 'b', 'move']), 'shelves[].boxes[].move');
});

test('a tree fits its map where every action is declared as it is, and each departure is said', () => {
  const add = MAP.scenes['/items']?.actions?.add as JsonGroup;
  const fits: JsonGroup = { items: [{ id: 'a', remove: { $: 'action', description: 'Removes it.', effect: 'destroy' } }], add: { $: 'action', ...add, off: 'Not now.' } };
  assert.deepEqual(fitsMap(MAP, '/items', fits), []);

  const drifts: JsonGroup = {
    items: [{ id: 'a', remove: { $: 'action', description: 'Removes it.' } }],
    add: { $: 'action', input: { type: 'object' } },
    sell: { $: 'action', description: 'Sells it.' },
  };
  assert.deepEqual(fitsMap(MAP, '/items', drifts), [
    'At /items, the action items[].remove says another effect than the map does.',
    'At /items, the action add says another input than the map does.',
    'At /items, the action add says another output than the map does.',
    'At /items, the action sell is not in the map\'s scene /items.',
  ]);
  assert.deepEqual(fitsMap(MAP, '/elsewhere', {}), ['The map has no scene whose template /elsewhere fits.']);
});
