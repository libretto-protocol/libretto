import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Reader, action, get, keysOf, overText, serve, type App, type Built, type JsonGroup, type ReadRequest, type Seated } from '../src/index.ts';

test('a reader follows a scene through text: it is sent on, holds the tree, and applies what it is answered', async () => {
  const state: { count: number; data: { [key: string]: Built } } = { count: 0, data: { b: 1 } };
  const app: App<string> = address => {
    if (address === '/old') return { moved: '/' };
    return {
      tree: {
        count: state.count,
        data: { ...state.data },
        add: action({ description: 'Adds one.' }, () => { state.count += 1; }),
        leave: action({ description: 'Leaves.' }, () => ({ moved: '/old' })),
      },
    };
  };
  const server = serve(app);
  const reader = new Reader(overText(server.seat('ada')), '/old');

  const first = await reader.read();
  assert.equal(reader.address, '/');
  assert.equal(first.changes, undefined);
  assert.deepEqual(keysOf(get(reader.tree as JsonGroup, 'data') as JsonGroup), ['b']);

  // A change made elsewhere comes as a difference.
  state.data.c = 3;
  const next = await reader.read();
  assert.deepEqual(next.changes, [{ path: ['data', 'c'], set: 3 }]);
  assert.deepEqual(keysOf(get(reader.tree as JsonGroup, 'data') as JsonGroup), ['b', 'c']);

  // An act says the version held, and the changes it is answered are applied.
  const taken = await reader.act(['add']);
  assert.ok(taken.taken);
  assert.equal(get(reader.tree as JsonGroup, 'count'), 1);
  assert.equal(reader.version, taken.version);
  assert.deepEqual(await reader.read(), { address: '/', tree: reader.tree, version: reader.version, changes: [], busy: false, refusal: undefined, reread: false });

  // An action that takes the seat elsewhere leaves the reader there, holding nothing of the scene it left.
  await reader.act(['leave']);
  assert.equal(reader.address, '/old');
  assert.equal(reader.tree, undefined);
});

test('a reader reads the scene whole where a difference does not fit', async () => {
  const reads: ReadRequest[] = [];
  const seated: Seated = {
    read: async request => {
      reads.push(request);
      if (request.since !== undefined) return { version: 'v2', since: request.since, changes: [{ path: ['missing', 'x'], set: 1 }] };
      return reads.length === 1 ? { version: 'v1', tree: { a: 1 } } : { version: 'v3', tree: { a: 3 } };
    },
    act: async request => ({ taken: true, version: 'v9', since: request.at as string, changes: [{ path: ['missing'], remove: true }] }),
    check: async () => ({ ok: true }),
  };
  const reader = new Reader(seated, '/');
  await reader.read();
  const seen = await reader.read({ wait: 5 });
  assert.equal(seen.reread, true);
  assert.deepEqual(seen.tree, { a: 3 });
  assert.equal(reader.version, 'v3');
  assert.deepEqual(reads, [{ address: '/' }, { address: '/', since: 'v1', wait: 5 }, { address: '/' }]);

  // The same where the changes an act is answered do not fit.
  await reader.act(['go']);
  assert.deepEqual(reads[3], { address: '/' });
  assert.deepEqual(reader.tree, { a: 3 });

  // A reader that an act brought on while a held read was under way reads again from where it is, and not whole.
  const asked: ReadRequest[] = [];
  let release = (): void => {};
  const moving: Seated = {
    read: async request => {
      asked.push(request);
      if (request.since === undefined) return { version: 'v1', tree: { a: 1 } };
      if (request.since === 'v1') {
        await new Promise<void>(resolve => { release = resolve; });
        return { version: 'v2', since: 'v1', changes: [{ path: ['a'], set: 2 }] };
      }
      return { version: 'v2', since: 'v2', changes: [] };
    },
    act: async request => ({ taken: true, version: 'v2', since: request.at as string, changes: [{ path: ['a'], set: 2 }] }),
    check: async () => ({ ok: true }),
  };
  const following = new Reader(moving, '/');
  await following.read();
  const held = following.read({ wait: 5 });
  await following.act(['go']);
  release();
  assert.equal((await held).reread, false);
  assert.deepEqual(asked, [{ address: '/' }, { address: '/', since: 'v1', wait: 5 }, { address: '/', since: 'v2', wait: 5 }]);
  assert.deepEqual(following.tree, { a: 2 });
});
