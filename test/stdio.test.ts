import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { serveStdio } from '../node/stdio.ts';
import type { Json, JsonGroup } from '../src/index.ts';

test('over input and output each message is a line, answered as it comes, and a line that is not JSON is the protocol\'s error', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = '';
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => { written += chunk; });

  // The first request is answered only once the second has been: a held answer keeps nothing else waiting.
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  const handle = async (message: Json): Promise<Json | undefined> => {
    const { id, method } = message as JsonGroup;
    if (id === undefined) return undefined;
    if (method === 'slow') await held;
    if (method === 'fast') release();
    if (method === 'fail') throw new Error('It broke.');
    return { jsonrpc: '2.0', id, result: { method: method as Json } };
  };
  const served = serveStdio(handle, { input, output });
  input.write('{"jsonrpc":"2.0","id":1,"method":"slow"}\n');
  input.write('{"jsonrpc":"2.0","id":2,"method":"fast"}\n');
  input.write('\n');
  input.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  input.write('not json\n');
  input.write('{"jsonrpc":"2.0","id":3,"method":"fail"}\n');
  input.end();
  await served;

  const lines = written.split('\n');
  assert.equal(lines.pop(), '');
  const answers = lines.map(line => JSON.parse(line) as JsonGroup);
  assert.equal(answers.length, 4);
  const byId = (id: Json): JsonGroup | undefined => answers.find(answer => answer.id === id);
  assert.deepEqual(byId(1), { jsonrpc: '2.0', id: 1, result: { method: 'slow' } });
  assert.deepEqual(byId(2), { jsonrpc: '2.0', id: 2, result: { method: 'fast' } });
  assert.ok(answers.indexOf(byId(2) as JsonGroup) < answers.indexOf(byId(1) as JsonGroup));
  assert.deepEqual(byId(null), { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: a message is one line of JSON.' } });
  assert.deepEqual(byId(3), { jsonrpc: '2.0', id: 3, error: { code: -32603, message: 'It broke.' } });
});
