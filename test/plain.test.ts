import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksLibretto, plain, serve, type HttpRequest, type HttpResponse, type JsonGroup } from '../src/index.ts';
import { MAP, items } from './map-fixture.ts';

const get = (target: string): HttpRequest => ({ method: 'GET', target, headers: {} });
const post = (target: string, body?: string): HttpRequest => ({ method: 'POST', target, headers: {}, ...(body === undefined ? {} : { body }) });
const json = (response: HttpResponse): JsonGroup => JSON.parse(response.body) as JsonGroup;

test('a scene is a GET of its address in the plain form, and an action a POST to its own path', async () => {
  const { state, app } = items();
  const api = plain(serve(app), MAP);

  const read = await api.handle('ada', get('/items'));
  assert.equal(read.status, 200);
  // The plain form is another representation of the scene, with a tag of its own.
  assert.match(read.headers.etag as string, /^"plain:.+"$/);
  assert.equal((await api.handle('ada', { ...get('/items'), headers: { 'if-none-match': read.headers.etag as string } })).status, 304);
  assert.deepEqual(json(read).items, [{ id: 'a', name: 'Apple' }, { id: 'b', name: 'Bread' }]);
  assert.deepEqual(await api.handle('ada', get('/')), { status: 303, headers: { location: '/items' }, body: '' });
  assert.equal((await api.handle('ada', get('/nowhere'))).status, 404);

  const added = await api.handle('ada', post('/items/add', '{"name":"Cheese"}'));
  assert.equal(added.status, 200);
  assert.deepEqual(json(added), { id: 'n1' });
  assert.deepEqual(await api.handle('ada', post('/items/items/a/remove')), { status: 204, headers: {}, body: '' });
  assert.deepEqual(state.items.map(item => item.name), ['Bread', 'Cheese']);
  assert.deepEqual(await api.handle('ada', post('/items/open')), { status: 201, headers: { location: '/items/new' }, body: '' });
  assert.equal((await api.handle('ada', post('/items/b/rename', '{"name":"Rye"}'))).status, 204);
  assert.equal(state.items[0]?.name, 'Rye');

  // `If-Match` with the plain form's tag holds while the scene is at that version, and is refused once it is not.
  const tag = (await api.handle('ada', get('/items/b'))).headers.etag as string;
  assert.equal((await api.handle('ada', { ...post('/items/b/rename', '{"name":"Spelt"}'), headers: { 'if-match': tag } })).status, 204);
  const late = await api.handle('ada', { ...post('/items/b/rename', '{"name":"Oat"}'), headers: { 'if-match': tag } });
  assert.deepEqual([late.status, json(late).code], [412, 'stale']);
  assert.equal(state.items[0]?.name, 'Spelt');

  const refusals: Array<[HttpRequest, number, string]> = [
    [post('/items/close'), 409, 'off'],
    [post('/items/add', '{"name":""}'), 422, 'invalid'],
    [post('/items/add', '{not json'), 422, 'invalid'],
    [post('/items/add', '[1]'), 422, 'invalid'],
    [post('/items/items/zz/remove'), 404, 'gone'],
    [post('/items/sell'), 404, 'gone'],
  ];
  for (const [request, status, code] of refusals) {
    const response = await api.handle('ada', request);
    assert.equal(response.status, status, request.target);
    assert.equal(response.headers['content-type'], 'application/problem+json');
    assert.equal(json(response).code, code, request.target);
  }
  assert.equal((await api.handle('ada', { method: 'PUT', target: '/items', headers: {} })).status, 405);
});

test('a reader asks for Libretto\'s own form by its media type', () => {
  assert.equal(asksLibretto({ method: 'GET', target: '/', headers: { accept: 'application/vnd.libretto+json' } }), true);
  assert.equal(asksLibretto({ method: 'GET', target: '/', headers: { accept: 'application/json' } }), false);
  assert.equal(asksLibretto({ method: 'GET', target: '/', headers: {} }), false);
});

test('the OpenAPI document has every scene and every action, with their parameters, bodies and refusals', () => {
  const doc = plain(serve(items().app), MAP, { version: '1' }).openapi as unknown as { [key: string]: unknown };
  assert.equal(doc.openapi, '3.1.0');
  assert.deepEqual(doc.info, { title: 'Items', version: '1' });
  const paths = doc.paths as { [path: string]: { [verb: string]: JsonGroup } };
  assert.deepEqual(Object.keys(paths), ['/', '/items', '/items/{id}', '/items/add', '/items/items/{itemsId}/remove', '/items/close', '/items/open', '/items/desk/say', '/items/{id}/rename']);

  assert.deepEqual(paths['/items/{id}']?.get?.parameters, [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }]);
  const add = paths['/items/add']?.post as JsonGroup & { responses: JsonGroup };
  assert.deepEqual((add.requestBody as JsonGroup).content, { 'application/json': { schema: MAP.scenes['/items']?.actions?.add?.input } });
  assert.equal((add.requestBody as JsonGroup).required, true);
  assert.deepEqual(Object.keys(add.responses).sort(), ['200', '201', '403', '404', '409', '412', '422']);
  const remove = paths['/items/items/{itemsId}/remove']?.post as JsonGroup & { responses: JsonGroup };
  assert.deepEqual((remove.parameters as JsonGroup[]).map(each => each.name), ['itemsId']);
  assert.equal(remove['x-effect'], 'destroy');
  assert.match(remove.description as string, /It cannot be undone\.$/);
  assert.ok('204' in remove.responses && !('200' in remove.responses));
  assert.equal(remove.requestBody, undefined);
});
