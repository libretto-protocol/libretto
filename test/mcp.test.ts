import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REVISIONS, action, mcp, serve, type App, type JsonGroup, type Outcome } from '../src/index.ts';
import { MAP, items } from './map-fixture.ts';

/** A small app with one scene at `/`: a count, an action that adds, one that cannot be undone, and one that is off. */
function till(): { state: { count: number; paid: boolean }; app: App<string> } {
  const state = { count: 0, paid: false };
  const app: App<string> = address => {
    if (address !== '/') return { refused: 'There is nothing there.', code: 'gone' };
    return {
      tree: {
        count: state.count,
        paid: state.paid,
        add: action({ description: 'Adds to the count.', input: { type: 'object', properties: { by: { type: 'integer', minimum: 1 } }, required: ['by'] } }, (input: JsonGroup): Outcome => {
          state.count += (input as { by: number }).by;
          return {};
        }),
        pay: action({ description: 'Pays.', effect: 'destroy' }, () => { state.paid = true; }),
        stop: action({ description: 'Stops the count.', off: 'It is not running.' }, () => {}),
      },
    };
  };
  return { state, app };
}

const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };

test('a read is answered with the request\'s answer, as a value and as the same JSON in text', async () => {
  const server = serve(till().app);
  const binding = mcp(server, { name: 'till', version: '1' });
  const answered = await binding.call('ada', 'read', { address: '/' });
  const expected = await server.read('ada', { address: '/', last: 30 });
  assert.ok(answered !== undefined && 'tree' in expected);
  assert.deepEqual(answered.structuredContent, expected);
  assert.equal(answered.content.length, 1);
  assert.deepEqual(JSON.parse(answered.content[0]?.text as string), expected);
  assert.equal(answered.isError, undefined);
});

test('a refusal is an answer marked as an error, with the app\'s sentence', async () => {
  const binding = mcp(serve(till().app), { name: 'till', version: '1' });
  const off = await binding.call('ada', 'act', { address: '/', path: ['stop'] });
  assert.equal(off?.isError, true);
  assert.deepEqual(off?.structuredContent, { taken: false, sentence: 'It is not running.', code: 'off' });
  assert.deepEqual(JSON.parse(off?.content[0]?.text as string), off?.structuredContent);

  const nowhere = await binding.call('ada', 'read', { address: '/nowhere' });
  assert.equal(nowhere?.isError, true);
  assert.deepEqual(nowhere?.structuredContent, { sentence: 'There is nothing there.', code: 'gone' });

  // A call whose own arguments are not the tool's is refused the same way, and a tool that is not there is no answer.
  const noPath = await binding.call('ada', 'act', { address: '/' });
  assert.equal(noPath?.isError, true);
  assert.equal((noPath?.structuredContent as JsonGroup).code, 'invalid');
  assert.equal(await binding.call('ada', 'open', { address: '/' }), undefined);
});

test('act refuses an action that cannot be undone, destroy refuses one that can, and neither does anything', async () => {
  const { state, app } = till();
  const binding = mcp(serve(app), { name: 'till', version: '1' });

  const wrongPay = await binding.call('ada', 'act', { address: '/', path: ['pay'] });
  assert.equal(wrongPay?.isError, true);
  assert.equal((wrongPay?.structuredContent as JsonGroup).code, 'effect');
  assert.equal(state.paid, false);

  const wrongAdd = await binding.call('ada', 'destroy', { address: '/', path: ['add'], input: { by: 2 } });
  assert.equal(wrongAdd?.isError, true);
  assert.equal((wrongAdd?.structuredContent as JsonGroup).code, 'effect');
  assert.equal(state.count, 0);

  const pay = await binding.call('ada', 'destroy', { address: '/', path: ['pay'] });
  assert.equal((pay?.structuredContent as JsonGroup).taken, true);
  assert.equal(state.paid, true);
  const add = await binding.call('ada', 'act', { address: '/', path: ['add'], input: { by: 2 } });
  assert.equal((add?.structuredContent as JsonGroup).taken, true);
  assert.equal(state.count, 2);
});

test('a request of the revision with no handshake and one of an earlier revision are each answered in their own shape', async () => {
  const binding = mcp(serve(till().app), { name: 'till', version: '1' });
  const names = ['read', 'act', 'destroy', 'check'];

  const modern = await binding.handle('ada', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }) as JsonGroup;
  const listed = modern.result as JsonGroup;
  assert.equal(listed.resultType, 'complete');
  assert.equal(listed.cacheScope, 'public');
  assert.equal(typeof listed.ttlMs, 'number');
  assert.deepEqual((listed.tools as JsonGroup[]).map(tool => tool.name), names);
  assert.deepEqual((listed._meta as JsonGroup)['io.modelcontextprotocol/serverInfo'], { name: 'till', version: '1' });

  const legacy = await binding.handle('ada', { jsonrpc: '2.0', id: 2, method: 'tools/list' }) as JsonGroup;
  assert.deepEqual(Object.keys(legacy.result as JsonGroup), ['tools']);
  assert.deepEqual(((legacy.result as JsonGroup).tools as JsonGroup[]).map(tool => tool.name), names);

  const called = await binding.handle('ada', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { _meta: META, name: 'check', arguments: { address: '/', path: ['pay'] } } }) as JsonGroup;
  assert.equal((called.result as JsonGroup).resultType, 'complete');
  assert.deepEqual((called.result as JsonGroup).structuredContent, { ok: true });

  const unknown = await binding.handle('ada', { jsonrpc: '2.0', id: 4, method: 'tools/list', params: { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } } }) as JsonGroup;
  assert.deepEqual(unknown.error, { code: -32022, message: 'Unsupported protocol version', data: { supported: [...REVISIONS], requested: '1900-01-01' } });

  const hello = (version: string) => binding.handle('ada', { jsonrpc: '2.0', id: 5, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'host', version: '1' } } }) as Promise<JsonGroup>;
  assert.equal(((await hello('2025-06-18')).result as JsonGroup).protocolVersion, '2025-06-18');
  assert.equal(((await hello('2001-01-01')).result as JsonGroup).protocolVersion, '2025-11-25');
  assert.deepEqual(((await hello('2025-11-25')).result as JsonGroup).capabilities, { tools: {} });

  // A notification asks for no answer, and a method the server does not have is that protocol's error.
  assert.equal(await binding.handle('ada', { jsonrpc: '2.0', method: 'notifications/initialized' }), undefined);
  const nothing = await binding.handle('ada', { jsonrpc: '2.0', id: 6, method: 'prompts/list', params: { _meta: META } }) as JsonGroup;
  assert.equal((nothing.error as JsonGroup).code, -32601);
  // Without a face there is no "show", and no page to read.
  const none = await binding.handle('ada', { jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: 'ui://libretto/face' } }) as JsonGroup;
  assert.equal((none.error as JsonGroup).code, -32002);

  // With a face, "show" names the page a host draws, the page is that resource, and "show" answers what "read" answers.
  const drawn = mcp(serve(till().app), { name: 'till', version: '1', face: '<!doctype html><title>face</title>' });
  const tools = ((await drawn.handle('ada', { jsonrpc: '2.0', id: 8, method: 'tools/list' }) as JsonGroup).result as JsonGroup).tools as JsonGroup[];
  assert.deepEqual(tools.map(tool => tool.name), [...names, 'show']);
  assert.deepEqual(tools[4]?._meta, { ui: { resourceUri: 'ui://libretto/face' } });
  assert.deepEqual(((await drawn.handle('ada', { jsonrpc: '2.0', id: 9, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'host', version: '1' } } }) as JsonGroup).result as JsonGroup).capabilities, { tools: {}, resources: {} });
  const page = (await drawn.handle('ada', { jsonrpc: '2.0', id: 10, method: 'resources/read', params: { uri: 'ui://libretto/face' } }) as JsonGroup).result as JsonGroup;
  assert.deepEqual(page.contents, [{ uri: 'ui://libretto/face', mimeType: 'text/html;profile=mcp-app', text: '<!doctype html><title>face</title>', _meta: { ui: { prefersBorder: true } } }]);
  const shown = await drawn.call('ada', 'show', { address: '/' });
  const read = await drawn.call('ada', 'read', { address: '/' });
  assert.deepEqual(shown?.structuredContent, read?.structuredContent);
});

test('an answer larger than one answer may hold is refused, with what the scene holds', async () => {
  const binding = mcp(serve(till().app), { name: 'till', version: '1', most: 200 });
  const large = await binding.call('ada', 'read', { address: '/' });
  assert.equal(large?.isError, true);
  const refusal = large?.structuredContent as JsonGroup;
  assert.equal(refusal.code, 'large');
  assert.match(refusal.sentence as string, /at most 200\./);
  assert.match(refusal.sentence as string, /\["count"\] \(1 characters\), \["paid"\] \(5 characters\), \["add"\]/);

  // One part of the same scene is small enough.
  const part = await binding.call('ada', 'read', { address: '/', part: ['count'] });
  assert.equal(part?.isError, undefined);
  assert.deepEqual((part?.structuredContent as JsonGroup).tree, { count: 0 });
});

test('with a map, every action of every scene is a tool of its own, its scene\'s values and its rows\' ids among its arguments', async () => {
  const { state, app } = items();
  const binding = mcp(serve(app), { name: 'items', version: '1', map: MAP });
  const byName = new Map(binding.tools.map(tool => [tool.name, tool]));
  assert.deepEqual([...byName.keys()], ['read', 'act', 'destroy', 'check', 'items_add', 'items_items_remove', 'items_close', 'items_open', 'items_desk_say', 'items_rename']);
  assert.deepEqual(byName.get('items_items_remove')?.inputSchema.required, ['_id']);
  assert.equal((byName.get('items_items_remove')?.annotations as JsonGroup).destructiveHint, true);
  assert.deepEqual(byName.get('items_rename')?.inputSchema.required, ['id', 'name']);
  assert.deepEqual(Object.keys(byName.get('items_rename')?.inputSchema.properties as JsonGroup), ['id', 'name']);

  assert.deepEqual((await binding.call('ada', 'items_add', { name: 'Cheese' }))?.structuredContent, { taken: true, version: ((await binding.call('ada', 'read', { address: '/items' }))?.structuredContent as JsonGroup).version as string, value: { id: 'n1' } });
  assert.equal(((await binding.call('ada', 'items_items_remove', { _id: 'a' }))?.structuredContent as JsonGroup).taken, true);
  assert.equal(((await binding.call('ada', 'items_rename', { id: 'b', name: 'Rye' }))?.structuredContent as JsonGroup).taken, true);
  assert.deepEqual(state.items.map(item => item.name), ['Rye', 'Cheese']);

  const noRow = await binding.call('ada', 'items_items_remove', {});
  assert.equal(noRow?.isError, true);
  assert.deepEqual(noRow?.structuredContent, { taken: false, sentence: 'Give "_id": the id of the row.', code: 'invalid' });
  const noScene = await binding.call('ada', 'items_rename', { name: 'Rye' });
  assert.equal((noScene?.structuredContent as JsonGroup).code, 'invalid');
  assert.equal((await binding.call('ada', 'items_close', {}))?.isError, true);
});
