import assert from 'node:assert/strict';
import { test } from 'node:test';
import { action, mcp, mcpSeated, serve, type App, type Ask, type Json, type JsonGroup, type McpBinding, type Outcome, type Peer, type Wire } from '../src/index.ts';

/**
 * A wire to a binding in this process, in place of a program's input and output: a message sent is handled and its
 * answer handed back, and a request the server makes of the reader goes down the same wire and waits for its answer.
 */
function wireTo<Seat>(binding: McpBinding<Seat>, seat: Seat): Wire {
  let take: ((message: JsonGroup) => void) | undefined;
  const asked = new Map<string, (result: Json) => void>();
  let capabilities: JsonGroup | undefined;
  let sent = 0;
  const peer: Peer = {
    request: (method, params) => new Promise<Json>(resolve => {
      const id = `server-${++sent}`;
      asked.set(id, resolve);
      take?.({ jsonrpc: '2.0', id, method, params });
    }),
    get capabilities() { return capabilities; },
  };
  return {
    listen: taker => { take = taker; },
    send: message => {
      if (typeof message.id === 'string' && message.method === undefined) {
        asked.get(message.id)?.(message.result as Json);
        asked.delete(message.id);
        return;
      }
      if (message.method === 'initialize') capabilities = ((message.params as JsonGroup).capabilities as JsonGroup | undefined) ?? {};
      void binding.handle(seat, message, peer).then(answer => { if (answer !== undefined) take?.(answer as JsonGroup); });
    },
  };
}

test('a reader over the binding reads, acts and checks, is answered as the server answers, and takes what cannot be undone with its own tool', async () => {
  const state = { count: 0, paid: false };
  const app: App<string> = address => {
    if (address !== '/') return { refused: 'There is nothing there.', code: 'gone' };
    return {
      tree: {
        count: state.count,
        add: action({ description: 'Adds to the count.', input: { type: 'object', properties: { by: { type: 'integer', minimum: 1 } }, required: ['by'] } }, (input: JsonGroup): Outcome => {
          state.count += (input as { by: number }).by;
          return {};
        }),
        pay: action({ description: 'Pays.', effect: 'destroy' }, () => { state.paid = true; }),
        stop: action({ description: 'Stops the count.', off: 'It is not running.' }, () => {}),
      },
    };
  };
  const server = serve(app);
  const seated = mcpSeated(wireTo(mcp(server, { name: 'till', version: '1' }), 'ada'));

  const first = await seated.read({ address: '/' });
  assert.ok('tree' in first);
  assert.equal(first.tree.count, 0);

  const acted = await seated.act({ address: '/', path: ['add'], input: { by: 2 }, at: first.version });
  assert.equal(acted.taken, true);
  assert.deepEqual(acted.taken && acted.changes, [{ path: ['count'], set: 2 }]);
  assert.equal(state.count, 2);

  // A refusal comes back as the protocol's own answer, as the server gives it.
  const unfit = { address: '/', path: ['add'], input: { by: 0 } };
  const checked = await seated.check(unfit);
  assert.equal(checked.ok, false);
  assert.deepEqual(checked, await server.check('ada', unfit));
  assert.deepEqual(await seated.act({ address: '/', path: ['stop'] }), { taken: false, sentence: 'It is not running.', code: 'off' });
  assert.deepEqual(await seated.read({ address: '/nowhere' }), { sentence: 'There is nothing there.', code: 'gone' });
  assert.equal(state.count, 2);

  // An action that cannot be undone has a tool of its own, and the reader finds it without being told.
  const paid = await seated.act({ address: '/', path: ['pay'] });
  assert.equal(paid.taken, true);
  assert.equal(state.paid, true);
});

test('a question the server asks of the person reaches the reader, and its answer the action, in either era of the protocol', async () => {
  for (const revision of ['2025-11-25', '2026-07-28']) {
    const state = { paid: 0 };
    const app: App<{ ask?: Ask }> = (_address, seat) => ({
      tree: {
        paid: state.paid,
        pay: action({ description: 'Pays.' }, async (): Promise<Outcome> => {
          if (seat.ask === undefined) return { refused: 'This client cannot be asked.', code: 'waiting' };
          const reply = await seat.ask({ key: 'confirm', message: 'Pay?', requestedSchema: { type: 'object', properties: { ok: { type: 'boolean' } } } });
          if (reply.action !== 'accept' || reply.content?.ok !== true) return { refused: `Not confirmed: ${reply.action}.`, code: 'declined' };
          state.paid += 1;
          return {};
        }),
      },
    });
    const binding = mcp(serve(app), { name: 'till', version: '1', asking: (seat, ask) => ({ ...seat, ask }) });

    const questions: string[] = [];
    const yes = mcpSeated(wireTo(binding, {}), { revision, ask: async question => { questions.push(question.message); return { action: 'accept', content: { ok: true } }; } });
    assert.equal((await yes.act({ address: '/', path: ['pay'] })).taken, true, revision);
    assert.equal(state.paid, 1, revision);
    assert.deepEqual(questions, ['Pay?'], revision);

    const no = mcpSeated(wireTo(binding, {}), { revision, ask: async () => ({ action: 'decline' }) });
    assert.deepEqual(await no.act({ address: '/', path: ['pay'] }), { taken: false, sentence: 'Not confirmed: decline.', code: 'declined' }, revision);

    // A reader that cannot ask says so, and the app answers in its own words.
    const mute = mcpSeated(wireTo(binding, {}), { revision });
    assert.deepEqual(await mute.act({ address: '/', path: ['pay'] }), { taken: false, sentence: 'This client cannot be asked.', code: 'waiting' }, revision);
    assert.equal(state.paid, 1, revision);
  }
});
