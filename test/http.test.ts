import assert from 'node:assert/strict';
import { test } from 'node:test';
import { action, http, httpSeated, serve, type App, type HttpRequest, type HttpResponse, type JsonGroup, type Outcome } from '../src/index.ts';

/** A small app with one scene at `/`, a scene that moved, and actions for each refusal. */
function desk(): { state: { count: number; note: string }; app: App<string> } {
  const state = { count: 0, note: 'start' };
  const app: App<string> = (address, seat) => {
    if (address === '/old') return { moved: '/' };
    if (address !== '/' && address !== '/?view=all') return { refused: 'There is nothing there.', code: 'gone' };
    if (seat === 'stranger') return { refused: 'This is not for you.', code: 'forbidden' };
    return {
      tree: {
        count: state.count,
        note: state.note,
        add: action({ description: 'Adds.', input: { type: 'object', properties: { by: { type: 'integer', minimum: 1 } }, required: ['by'] } }, (input: JsonGroup): Outcome => {
          state.count += (input as { by: number }).by;
          return {};
        }),
        stop: action({ description: 'Stops.', off: 'It is not running.' }, () => {}),
        fail: action({ description: 'Fails.' }, (): Outcome => ({ refused: 'It did not work.', code: 'broken' })),
      },
    };
  };
  return { state, app };
}

const get = (target: string, headers: HttpRequest['headers'] = {}): HttpRequest => ({ method: 'GET', target, headers });
const post = (target: string, body: unknown, headers: HttpRequest['headers'] = {}): HttpRequest => ({ method: 'POST', target, headers, body: JSON.stringify(body) });
const body = (response: HttpResponse): JsonGroup => JSON.parse(response.body) as JsonGroup;

test('a GET reads the scene, with its version as the entity tag, from a version and by part; another address is a body', async () => {
  const { state, app } = desk();
  const binding = http(serve(app));
  const first = await binding.handle('ada', get('/'));
  assert.equal(first.status, 200);
  assert.equal(first.headers['content-type'], 'application/json');
  const version = body(first).version as string;
  assert.equal(first.headers.etag, `"${version}"`);
  // A scene is one seat's: a whole tree is kept only for it, and asked again before it is used.
  assert.equal(first.headers['cache-control'], 'private, no-cache');
  assert.equal(first.headers.vary, 'Accept, Libretto-Since, Libretto-Part, Libretto-Last, Prefer');
  const unchanged = await binding.handle('ada', get('/', { 'if-none-match': first.headers.etag as string }));
  assert.deepEqual([unchanged.status, unchanged.body], [304, '']);

  state.count = 3;
  assert.equal((await binding.handle('ada', get('/', { 'if-none-match': first.headers.etag as string }))).status, 200);
  const difference = await binding.handle('ada', get('/', { 'libretto-since': version }));
  // A difference is not the representation its tag names, so no cache keeps it.
  assert.equal(difference.headers['cache-control'], 'no-store');
  const next = body(difference);
  assert.equal(next.since, version);
  assert.deepEqual(next.changes, [{ path: ['count'], set: 3 }]);
  const held = await binding.handle('ada', get('/', { prefer: 'wait=0' }));
  assert.equal(held.headers['preference-applied'], 'wait=0');
  assert.equal(held.headers['cache-control'], 'no-store');

  assert.deepEqual(body(await binding.handle('ada', get('/', { 'libretto-part': '["note"]' }))).tree, { note: 'start' });
  // The app's own query is the address's, untouched.
  assert.equal((body(await binding.handle('ada', get('/?view=all'))).tree as JsonGroup).count, 3);

  const moved = await binding.handle('ada', get('/old'));
  assert.equal(moved.status, 200);
  assert.deepEqual(body(moved), { moved: '/' });
  assert.equal(moved.headers.location, undefined);

  const head = await binding.handle('ada', { method: 'HEAD', target: '/', headers: {} });
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
});

test('a POST acts, with Libretto-At as the version it chose on, and with Libretto-Request: check it only checks', async () => {
  const { state, app } = desk();
  const binding = http(serve(app));
  const version = body(await binding.handle('ada', get('/'))).version as string;

  const checked = await binding.handle('ada', post('/', { path: ['add'], input: { by: 2 } }, { 'libretto-request': 'check' }));
  assert.equal(checked.status, 200);
  assert.deepEqual(body(checked), { ok: true });
  assert.equal(state.count, 0);

  const acted = await binding.handle('ada', post('/', { path: ['add'], input: { by: 2 } }, { 'libretto-at': version }));
  assert.equal(acted.status, 200);
  const answer = body(acted);
  assert.equal(answer.taken, true);
  assert.equal(answer.since, version);
  assert.deepEqual(answer.changes, [{ path: ['count'], set: 2 }]);
  assert.equal(acted.headers.etag, `"${answer.version as string}"`);
  assert.equal(state.count, 2);

  // If-Match keeps HTTP's meaning: an act is not done unless the scene is at that version now.
  const late = await binding.handle('ada', post('/', { path: ['add'], input: { by: 2 } }, { 'if-match': `"${version}"` }));
  assert.equal(late.status, 412);
  assert.equal(body(late).code, 'stale');
  assert.equal(state.count, 2);
  const timely = await binding.handle('ada', post('/', { path: ['add'], input: { by: 2 } }, { 'if-match': acted.headers.etag as string }));
  assert.equal(timely.status, 200);
  assert.equal(state.count, 4);
});

test('each refusal is a problem document with its status, and a method the binding does not take is a 405', async () => {
  const binding = http(serve(desk().app, { stale: () => true }));
  const version = body(await binding.handle('ada', get('/'))).version as string;
  await binding.handle('ada', post('/', { path: ['add'], input: { by: 1 } }));
  const rows: Array<[string, Promise<HttpResponse>, number, string]> = [
    ['off', binding.handle('ada', post('/', { path: ['stop'] })), 409, 'It is not running.'],
    ['invalid', binding.handle('ada', post('/', { path: ['add'], input: { by: 0 } })), 422, 'The arguments do not fit. by: This must be at least 1.'],
    ['gone', binding.handle('ada', get('/nowhere')), 404, 'There is nothing there.'],
    ['forbidden', binding.handle('stranger', get('/')), 403, 'This is not for you.'],
    ['stale', binding.handle('ada', post('/', { path: ['add'], input: { by: 1 } }, { 'libretto-at': version })), 412, 'The scene has changed since it was read.'],
    ['broken', binding.handle('ada', post('/', { path: ['fail'] })), 422, 'It did not work.'],
  ];
  for (const [code, pending, status, sentence] of rows) {
    const response = await pending;
    assert.equal(response.status, status, code);
    assert.equal(response.headers['content-type'], 'application/problem+json', code);
    const problem = body(response);
    assert.equal(problem.code, code);
    assert.equal(problem.status, status);
    assert.equal(problem.sentence, sentence);
    assert.equal(problem.detail, sentence);
  }

  const put = await binding.handle('ada', { method: 'PUT', target: '/', headers: {} });
  assert.equal(put.status, 405);
  assert.equal(put.headers.allow, 'GET, HEAD, POST');
});

test('a request whose headers or body are not the binding\'s is refused as invalid, and nothing is done', async () => {
  const { state, app } = desk();
  const binding = http(serve(app));
  const refusals: Array<[HttpRequest, string]> = [
    [get('/', { prefer: 'wait=soon' }), 'The preference "wait" is a number of seconds.'],
    [get('/', { 'libretto-part': 'note' }), 'The header Libretto-Part is a path written as JSON, such as ["desk", "messages"].'],
    [get('/', { 'libretto-part': '["a", 1]' }), 'The header Libretto-Part is a path written as JSON, such as ["desk", "messages"].'],
    [get('/', { 'libretto-last': '0' }), 'The header Libretto-Last is a whole number above zero.'],
    [get('orders'), 'A request names a scene by its address, which starts with "/".'],
    [{ method: 'POST', target: '/', headers: {}, body: '{not json' }, 'The body is not JSON.'],
    [post('/', { path: 'add' }), 'Give "path": the action\'s name, a list of strings such as ["items", "b7", "remove"].'],
    [post('/', { path: ['add'], input: [1] }), '"input" is an object, each argument under its name.'],
  ];
  for (const [request, sentence] of refusals) {
    const response = await binding.handle('ada', request);
    assert.equal(response.status, 422, sentence);
    assert.equal(body(response).code, 'invalid');
    assert.equal(body(response).sentence, sentence);
  }
  assert.equal(state.count, 0);
});

test('the reader\'s half asks the three requests over the binding and gives back the protocol\'s own answers', async () => {
  const { state, app } = desk();
  const binding = http(serve(app, { stale: () => true }));
  const sent: HttpRequest[] = [];
  const seated = httpSeated(request => { sent.push(request); return binding.handle(request.headers.authorization === 'Bearer ada' ? 'ada' : 'stranger', request); }, { authorization: 'Bearer ada' });

  const first = await seated.read({ address: '/', part: ['count'], last: 5 });
  assert.ok('tree' in first);
  assert.deepEqual(first.tree, { count: 0 });
  assert.deepEqual(sent[0]?.headers, { accept: 'application/vnd.libretto+json', authorization: 'Bearer ada', 'libretto-part': '["count"]', 'libretto-last': '5' });

  const acted = await seated.act({ address: '/', path: ['add'], input: { by: 2 }, at: first.version, key: 'k1' });
  assert.equal(acted.taken, true);
  assert.deepEqual(acted.taken && acted.changes, [{ path: ['count'], set: 2 }]);
  assert.equal(sent[1]?.headers['libretto-at'], first.version);
  assert.equal(sent[1]?.headers['idempotency-key'], '"k1"');
  assert.equal(state.count, 2);
  // The key, sent in quotes, is read as the same key: the act sent again is not done again.
  const again = await binding.handle('ada', post('/', { path: ['add'], input: { by: 2 } }, { 'idempotency-key': '"k1"' }));
  assert.equal(again.status, 200);
  assert.equal(state.count, 2);

  const next = await seated.read({ address: '/', since: first.version, wait: 0, settled: true });
  assert.equal(sent[2]?.headers.prefer, 'settled, wait=0');
  assert.ok('since' in next);

  // A refusal comes back as the protocol's answer, without the problem document's own members.
  assert.deepEqual(await seated.act({ address: '/', path: ['stop'] }), { taken: false, sentence: 'It is not running.', code: 'off' });
  assert.deepEqual(await seated.act({ address: '/', path: ['add'], input: { by: 1 }, at: first.version }), { taken: false, sentence: 'The scene has changed since it was read.', code: 'stale' });
  assert.deepEqual(await seated.check({ address: '/', path: ['add'], input: { by: 0 } }), { ok: false, sentence: 'The arguments do not fit. by: This must be at least 1.', code: 'invalid', issues: { by: 'This must be at least 1.' } });
  assert.deepEqual(await seated.check({ address: '/', path: ['add'], input: { by: 1 } }), { ok: true });
  assert.deepEqual(await seated.read({ address: '/nowhere' }), { sentence: 'There is nothing there.', code: 'gone' });
  assert.equal(state.count, 2);
});
