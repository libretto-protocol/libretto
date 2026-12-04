import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openShop } from '../examples/shop/shop.ts';
import { conform, overText, serve, type Seated } from '../src/index.ts';

test('the suite finds nothing in the library\'s own server, through text, with actions taken', async () => {
  const seated = overText(serve(openShop().app, { checked: true }).seat('reader'));
  assert.deepEqual(await conform(seated, {
    start: ['/', '/orders/99', '/orders/41'],
    acts: [
      { address: '/orders/42', path: ['add'], input: { name: 'Strainer', quantity: 2 } },
      { address: '/orders/42', path: ['items', 'b7', 'remove'] },
      { address: '/orders/42', path: ['desk', 'say'], input: { line: 'When does it ship?' } },
      { address: '/orders', path: ['start'] },
    ],
  }), []);
});

test('the suite says where a server departs from the spec', async () => {
  // The clerk sees actions that are off: an order that is paid, and one that cannot be shipped yet.
  const good = serve(openShop().app).seat('clerk');
  // A server that is right but for one thing each time, and what the suite must then say.
  const rows: Array<[Partial<Seated>, RegExp]> = [
    // It takes an action that is off.
    [{ act: async request => request.path[0] === 'no-such-action-here' ? good.act(request) : { taken: true, version: 'v' } }, /the action is off, and an act was not refused with its sentence \(6\.2\)/],
    // It answers ok to a check of an action that is off.
    [{ check: async () => ({ ok: true }) }, /the action is off, and a check was not refused with its sentence \(6\.5\)/],
    // It gives a difference that does not fit the tree it starts from.
    [{ read: async request => request.since === undefined ? good.read(request) : { version: 'next', since: request.since, changes: [{ path: ['missing', 'x'], set: 1 }] } }, /the difference does not fit the tree at the version it starts from \(section 9\)/],
    // It gives a tree that does not fit the data model.
    [{ read: async request => {
      const answer = await good.read(request);
      return 'tree' in answer ? { ...answer, tree: { ...answer.tree, '1st': { $: 'action' } } } : answer;
    } }, /the tree does not fit the data model \(section 3\)\. At \["1st"\]/],
    // It refuses with no sentence.
    [{ act: async () => ({ taken: false }) as never }, /a refusal has no sentence \(6\.3\)/],
  ];
  for (const [wrong, sentence] of rows) {
    const found = await conform({ ...good, ...wrong }, { start: ['/orders/41', '/orders/42'] });
    assert.ok(found.some(each => sentence.test(each)), `${sentence}: ${found.join(' | ')}`);
  }
});
