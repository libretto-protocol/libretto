import assert from 'node:assert/strict';
import { test } from 'node:test';
import { action, apply, same, serve, conversation, type App, type Difference, type JsonGroup, type Outcome, type ReadAnswer, type Taken, type Whole } from '../src/index.ts';
import { flush, handClock } from './helpers.ts';
import { MAP, items } from './map-fixture.ts';

/** A small app with one scene at `/`: a count, a note, and an action for each answer an act can get. */
function counter(): { state: { count: number; note: string; busy: boolean }; app: App<string> } {
  const state = { count: 0, note: 'start', busy: false };
  const app: App<string> = (address, seat) => {
    if (address === '/old') return { moved: '/' };
    if (address !== '/') return { refused: 'There is nothing there.', code: 'gone' };
    if (seat === 'stranger') return { refused: 'This is not for you.', code: 'forbidden' };
    return {
      busy: state.busy,
      tree: {
        count: state.count,
        note: state.note,
        add: action({ description: 'Adds to the count.', input: { type: 'object', properties: { by: { type: 'integer', minimum: 1 } }, required: ['by'] } }, (input: JsonGroup): Outcome => {
          state.count += (input as { by: number }).by;
          return { value: { count: state.count } };
        }),
        stop: action({ description: 'Stops the count.', off: 'It is not running.' }, () => {}),
        leave: action({ description: 'Leaves.' }, (): Outcome => ({ moved: '/old' })),
        work: action({ description: 'Starts work.' }, (): Outcome => {
          state.busy = true;
          return { busy: true };
        }),
        fail: action({ description: 'Fails.' }, (): Outcome => ({ refused: 'It did not work.', code: 'broken' })),
        size: action({ description: 'Chooses a size.', input: { type: 'object', properties: { kind: { type: 'string' } } } }, {
          take: () => {},
          check: (input: JsonGroup) => ({ input: { type: 'object', properties: { kind: { type: 'string' }, size: { enum: (input as { kind?: string }).kind === 'tea' ? ['50 g', '250 g'] : ['one'] } } } }),
        }),
        rows: [{ id: 'r', press: action({ description: 'Presses.' }, () => { state.note += '!'; }) }],
      },
    };
  };
  return { state, app };
}

test('a read answers the whole tree, a difference or no changes, and stays right with nothing remembered', async () => {
  const { state, app } = counter();
  const server = serve(app);
  const seat = server.seat('ada');
  const first = await seat.read({ address: '/' }) as Whole;
  assert.equal(typeof first.version, 'string');
  assert.deepEqual(await seat.read({ address: '/', since: first.version }), { version: first.version, since: first.version, changes: [] });

  state.count = 5;
  const next = await seat.read({ address: '/', since: first.version }) as Difference;
  assert.deepEqual(next.changes, [{ path: ['count'], set: 5 }]);
  assert.equal(next.since, first.version);
  // The difference applied to the tree at the version it starts from gives the tree at the version it names (spec 9).
  const whole = await seat.read({ address: '/' }) as Whole;
  const applied = apply(first.tree, next.changes);
  assert.equal(whole.version, next.version);
  assert.ok(applied.ok && same(applied.value, whole.tree));

  // What the server remembers is a cache. With it emptied a reader that is up to date is still told so, and one that is behind gets the whole tree.
  server.forget();
  assert.deepEqual(await seat.read({ address: '/', since: next.version }), { version: next.version, since: next.version, changes: [] });
  server.forget();
  assert.deepEqual(await seat.read({ address: '/', since: first.version }), whole);

  assert.deepEqual(await seat.read({ address: '/old' }), { moved: '/' });
  assert.deepEqual(await seat.read({ address: '/nowhere', since: first.version }), { sentence: 'There is nothing there.', code: 'gone' });
  assert.deepEqual(await server.read('stranger', { address: '/' }), { sentence: 'This is not for you.', code: 'forbidden' });
});

test('a read that waits is held until something changes, until nothing more is coming, or until its time is up', async () => {
  const { state, app } = counter();
  const clock = handClock();
  const server = serve(app, { after: clock.after });
  const seat = server.seat('ada');
  let version = (await seat.read({ address: '/' }) as Whole).version;
  let answered: ReadAnswer | undefined;
  const ask = (how: { wait?: number; settled?: boolean }): Promise<void> => {
    answered = undefined;
    return seat.read({ address: '/', since: version, ...how }).then(answer => { answered = answer; });
  };

  // Held while nothing changed, and answered as soon as something does.
  let held = ask({ wait: 10 });
  await flush();
  assert.equal(answered, undefined);
  state.count = 1;
  server.changed();
  await held;
  assert.deepEqual((answered as unknown as Difference).changes, [{ path: ['count'], set: 1 }]);
  version = (answered as unknown as Difference).version;

  // Answered "nothing changed" when the time is up, and not before.
  held = ask({ wait: 10 });
  await flush();
  clock.pass(9000);
  await flush();
  assert.equal(answered, undefined);
  clock.pass(1000);
  await held;
  assert.deepEqual(answered, { version, since: version, changes: [] });

  // With `settled`, held while more is coming, though something has changed already.
  state.busy = true;
  held = ask({ settled: true, wait: 10 });
  await flush();
  state.count = 2;
  server.changed();
  await flush();
  assert.equal(answered, undefined);
  state.busy = false;
  server.changed();
  await held;
  assert.deepEqual(answered, { version: (answered as unknown as Difference).version, since: version, changes: [{ path: ['count'], set: 2 }] });
  version = (answered as unknown as Difference).version;

  // With `settled` and nothing coming, answered at once, though nothing changed and it said it would wait.
  await ask({ settled: true, wait: 10 });
  assert.deepEqual(answered, { version, since: version, changes: [] });

  // A server that was given no way to wait answers at once.
  assert.deepEqual(await serve(app).seat('ada').read({ address: '/', since: version, wait: 10 }), { version, since: version, changes: [] });
});

test('an act is refused where it must be, and an action that was taken says what it gave', async () => {
  const { state, app } = counter();
  const server = serve(app);
  const seat = server.seat('ada');
  const first = await seat.read({ address: '/' }) as Whole;

  assert.deepEqual(await seat.act({ address: '/', path: ['stop'] }), { taken: false, sentence: 'It is not running.', code: 'off' });
  assert.deepEqual(await seat.act({ address: '/', path: ['add'], input: { by: 0 } }), {
    taken: false,
    sentence: 'The arguments do not fit. by: This must be at least 1.',
    code: 'invalid',
    issues: { by: 'This must be at least 1.' },
  });
  for (const request of [{ address: '/', path: ['nothing'] }, { address: '/', path: ['count'] }, { address: '/', path: ['rows', 0, 'press'] }, { address: '/old', path: ['add'] }, { address: '/nowhere', path: ['add'] }]) {
    const refused = await seat.act(request);
    assert.ok(!refused.taken && refused.code === 'gone', JSON.stringify(request));
  }
  assert.deepEqual(await seat.act({ address: '/', path: ['fail'] }), { taken: false, sentence: 'It did not work.', code: 'broken' });
  assert.equal(state.count, 0);

  // Taken, with the version the seat had read: the answer carries the value and the way from that version to the new one.
  const taken = await seat.act({ address: '/', path: ['add'], input: { by: 2 }, at: first.version }) as Taken;
  const now = await seat.read({ address: '/' }) as Whole;
  assert.deepEqual(taken, { taken: true, version: now.version, value: { count: 2 }, since: first.version, changes: [{ path: ['count'], set: 2 }] });
  const applied = apply(first.tree, taken.changes ?? []);
  assert.ok(applied.ok && same(applied.value, now.tree));

  // Without `at` the answer carries no changes. An action in a row is named through the row's id.
  const pressed = await seat.act({ address: '/', path: ['rows', 'r', 'press'] }) as Taken;
  assert.deepEqual(Object.keys(pressed).sort(), ['taken', 'version']);
  assert.equal(state.note, 'start!');

  assert.equal((await seat.act({ address: '/', path: ['leave'] }) as Taken).moved, '/old');
  assert.equal((await seat.act({ address: '/', path: ['work'] }) as Taken).busy, true);
  assert.equal((await seat.read({ address: '/' }) as Whole).busy, true);

  // A server may refuse an action chosen on a version that is no longer the scene's, and says so with `stale`.
  const strict = serve(app, { stale: () => 'Read the scene again first.' }).seat('ada');
  assert.deepEqual(await strict.act({ address: '/', path: ['add'], input: { by: 1 }, at: first.version }), { taken: false, sentence: 'Read the scene again first.', code: 'stale' });
  const current = (await strict.read({ address: '/' }) as Whole).version;
  assert.equal((await strict.act({ address: '/', path: ['add'], input: { by: 1 }, at: current })).taken, true);
});

test('a check answers what an act would be answered, and changes nothing', async () => {
  const { state, app } = counter();
  const seat = serve(app).seat('ada');
  const before = (await seat.read({ address: '/' }) as Whole).version;

  assert.deepEqual(await seat.check({ address: '/', path: ['add'], input: { by: 1 } }), { ok: true });
  assert.deepEqual(await seat.check({ address: '/', path: ['add'] }), { ok: false, sentence: 'The arguments do not fit. by: This is needed.', code: 'invalid', issues: { by: 'This is needed.' } });
  assert.deepEqual(await seat.check({ address: '/', path: ['stop'] }), { ok: false, sentence: 'It is not running.', code: 'off' });
  const gone = await seat.check({ address: '/', path: ['nothing'] });
  assert.ok(!gone.ok && gone.code === 'gone');
  // An answer may carry the action's schema as it would be with the arguments so far.
  assert.deepEqual(await seat.check({ address: '/', path: ['size'], input: { kind: 'tea' } }), {
    ok: true,
    input: { type: 'object', properties: { kind: { type: 'string' }, size: { enum: ['50 g', '250 g'] } } },
  });

  assert.equal((await seat.read({ address: '/' }) as Whole).version, before);
  assert.deepEqual(state, { count: 0, note: 'start', busy: false });
});

test('an act or a check at an address that has moved is refused as gone and says where the scene is', async () => {
  const server = serve(counter().app);
  const refusal = { sentence: 'The scene is at / now.', code: 'gone', moved: '/' };
  assert.deepEqual(await server.act('ada', { address: '/old', path: ['add'], input: { by: 1 } }), { taken: false, ...refusal });
  assert.deepEqual(await server.check('ada', { address: '/old', path: ['add'] }), { ok: false, ...refusal });
});

/** An app with one scene at `/`: a note, and a conversation whose messages are the ids given. */
function desk(): { state: { note: string; messages: string[] }; app: App<string> } {
  const state = { note: 'start', messages: ['m1', 'm2', 'm3'] };
  const app: App<string> = () => ({
    tree: { note: state.note, desk: conversation({ messages: state.messages.map(id => ({ id, text: `message ${id}`, status: 'said' })) }) },
  });
  return { state, app };
}
const message = (id: string): JsonGroup => ({ id, text: `message ${id}`, status: 'said' });

test('a read of a view from a version is answered that view\'s changes, and nothing from outside it', async () => {
  const { state, app } = desk();
  const seat = serve(app).seat('ada');
  const asked = { address: '/', part: ['desk', 'messages'], last: 2 };
  const first = await seat.read(asked) as Whole;
  assert.deepEqual(first, { version: first.version, tree: { desk: { $: 'conversation', messages: [message('m2'), message('m3')] } }, part: ['desk', 'messages'], cut: [{ path: ['desk', 'messages'], count: 3 }] });

  // The scene changes outside the view only: no changes, at the scene's new version.
  state.note = 'changed';
  const outside = await seat.read({ ...asked, since: first.version }) as Difference;
  assert.notEqual(outside.version, first.version);
  assert.deepEqual(outside, { version: outside.version, since: first.version, changes: [], part: ['desk', 'messages'], cut: [{ path: ['desk', 'messages'], count: 3 }] });

  // A message is said: the changes take the view that was read to the view now, and the count is the scene's.
  state.messages.push('m4');
  const next = await seat.read({ ...asked, since: first.version }) as Difference;
  assert.deepEqual(next.cut, [{ path: ['desk', 'messages'], count: 4 }]);
  assert.ok(next.changes.length > 0);
  for (const change of next.changes) assert.deepEqual(change.path.slice(0, 2), ['desk', 'messages']);
  const applied = apply(first.tree, next.changes);
  assert.ok(applied.ok);
  assert.deepEqual(applied.value, { desk: { $: 'conversation', messages: [message('m3'), message('m4')] } });

  // A part that is not there is refused, and so is a request that is not a view's.
  assert.deepEqual(await seat.read({ address: '/', part: ['shelf'] }), { sentence: 'Nothing is at ["shelf"] now.', code: 'gone' });
  assert.deepEqual(await seat.read({ address: '/', last: 0 }), { sentence: 'A `last` is a whole number above zero.', code: 'invalid' });
});

test('a read that waits on a view is held while only the rest of the scene changes', async () => {
  const { state, app } = desk();
  const clock = handClock();
  // One tree remembered: the change elsewhere would push out the tree at `since`, which the held read keeps itself.
  const server = serve(app, { after: clock.after, keep: 1 });
  const seat = server.seat('ada');
  const asked = { address: '/', part: ['desk'], last: 2 };
  const first = await seat.read(asked) as Whole;

  let answer: ReadAnswer | undefined;
  const held = seat.read({ ...asked, since: first.version, wait: 30 }).then(given => { answer = given; });
  await flush();
  state.note = 'changed';
  server.changed();
  await flush();
  assert.equal(answer, undefined);

  state.messages.push('m4');
  server.changed();
  await held;
  assert.ok(answer !== undefined && 'changes' in answer, 'answered a difference, not the whole view');
  const applied = apply(first.tree, (answer as unknown as Difference).changes);
  assert.ok(applied.ok);
  assert.deepEqual(applied.value, { desk: { $: 'conversation', messages: [message('m3'), message('m4')] } });
});

test('an act sent again with its key is answered as it was and done once, and a refusal before doing anything is not kept', async () => {
  const state = { count: 0, open: false };
  const app: App<string> = () => ({
    tree: {
      count: state.count,
      add: action({ description: 'Adds one.', off: state.open ? undefined : 'It is closed.' }, () => { state.count += 1; }),
      reset: action({ description: 'Resets.' }, () => { state.count = 0; }),
    },
  });
  const server = serve(app);

  // Refused while off: the key is not kept, so the same act once it is on is done.
  const closed = await server.act('ada', { address: '/', path: ['add'], key: 'k1' });
  assert.equal(closed.taken, false);
  state.open = true;
  const first = await server.act('ada', { address: '/', path: ['add'], key: 'k1' });
  const again = await server.act('ada', { address: '/', path: ['add'], key: 'k1' });
  assert.equal(first.taken, true);
  assert.deepEqual(again, first);
  assert.equal(state.count, 1);

  // The same key for another action is refused, and another seat may use the same key.
  assert.deepEqual(await server.act('ada', { address: '/', path: ['reset'], key: 'k1' }), { taken: false, sentence: 'This key was sent with another action.', code: 'invalid' });
  assert.equal((await server.act('bea', { address: '/', path: ['add'], key: 'k1' })).taken, true);
  assert.equal(state.count, 2);

  // Without a key an act is done each time it is sent.
  await server.act('ada', { address: '/', path: ['add'] });
  await server.act('ada', { address: '/', path: ['add'] });
  assert.equal(state.count, 4);
});

test('a server that is checked holds every tree to its map, and a tree that drifts from it is not answered', async () => {
  const { app } = items();
  const fits = serve(app, { checked: true, map: MAP });
  assert.ok('tree' in await fits.read('ada', { address: '/items' }));
  const drifted: App<string> = () => ({ tree: { sell: action({ description: 'Sells it.' }) } });
  const checked = serve(drifted, { checked: true, map: MAP });
  await assert.rejects(checked.read('ada', { address: '/items' }), { message: 'The scene at /items does not fit the data model. At /items, the action sell is not in the map\'s scene /items.' });
});
