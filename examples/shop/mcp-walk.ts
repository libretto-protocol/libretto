/**
 * The shop reached through the binding for the Model Context Protocol, printed: the messages a model's host would
 * send, and what it is answered.
 *
 * Every message passes as JSON text, as it would over a process's input and output. The script uses no timer: the
 * server's waits run on a clock moved by hand, so it prints the same every time.
 *
 * Run it with `node examples/shop/mcp-walk.ts`.
 */
import { mcp, pretty, readJson, serve, writeJson, type After, type Json, type JsonGroup, type SimpleServer } from '../../src/index.ts';
import { openShop, type Seat } from './app.ts';

declare const console: { log(line: string): void };

/** A clock moved by hand: `after` is what the server waits with, and `pass` lets that much time go by. */
function handClock(): { after: After; pass(milliseconds: number): void } {
  let now = 0;
  const waits: Array<{ at: number; run: () => void }> = [];
  return {
    after: (milliseconds, run) => {
      const wait = { at: now + milliseconds, run };
      waits.push(wait);
      return () => {
        const index = waits.indexOf(wait);
        if (index >= 0) waits.splice(index, 1);
      };
    },
    pass: milliseconds => {
      now += milliseconds;
      for (const wait of waits.filter(each => each.at <= now)) {
        waits.splice(waits.indexOf(wait), 1);
        wait.run();
      }
    },
  };
}

/** Lets everything that can run now run, so that a read which is going to be held is held. */
async function breathe(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) await Promise.resolve();
}

const heading = (text: string): void => console.log(`\n== ${text}`);

async function main(): Promise<void> {
  const clock = handClock();
  const shop = openShop(() => server.changed());
  const server: SimpleServer<Seat> = serve(shop.app, { after: clock.after, checked: true });
  const binding = mcp(server, { name: 'shop', version: '0.1.0', title: 'A small shop', instructions: 'A small shop: your orders, and a desk to ask.' });

  // What a client of the revision with no handshake puts into every request.
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  let next = 1;
  /** Sends one request as text, as one seat, and reads the answer back from text. */
  const send = async (seat: Seat, method: string, params: JsonGroup = {}, modern = true): Promise<JsonGroup> => {
    const text = writeJson({ jsonrpc: '2.0', id: next++, method, params: modern ? { ...params, _meta: meta } : params });
    const read = readJson(text);
    if (!read.ok) throw new Error(read.sentence);
    const answer = await binding.handle(seat, read.value);
    const back = readJson(writeJson(answer as Json));
    if (!back.ok) throw new Error(back.sentence);
    return back.value as JsonGroup;
  };
  /** Calls a tool and prints what a model is given: the text of the answer, and whether it is a refusal. */
  const call = async (seat: Seat, name: string, args: JsonGroup, whole = false): Promise<JsonGroup> => {
    console.log(`${name} ${writeJson(args)}`);
    const answer = await send(seat, 'tools/call', { name, arguments: args });
    const result = answer.result as JsonGroup | undefined;
    if (result === undefined) {
      console.log(`  protocol error: ${writeJson(answer.error as Json)}`);
      return {};
    }
    const text = ((result.content as Json[])[0] as JsonGroup).text as string;
    const said = whole ? pretty(text) : text.length > 400 ? `${text.slice(0, 400)} … (${text.length} characters)` : text;
    console.log(`${result.isError === true ? '  refused: ' : '  '}${said}`);
    return result.structuredContent as JsonGroup;
  };

  heading('A client with no handshake asks what the server is');
  console.log(pretty(writeJson(await send('reader', 'server/discover'))));

  heading('The tools: the same four in every app');
  const listed = (await send('reader', 'tools/list')).result as JsonGroup;
  for (const tool of listed.tools as JsonGroup[]) console.log(`${tool.name as string}  ${writeJson(tool.annotations as Json)}`);

  heading('A client of an earlier revision opens with a handshake, and is answered in its revision');
  const hello = await send('reader', 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'a host', version: '1' } }, false);
  console.log(writeJson({ protocolVersion: (hello.result as JsonGroup).protocolVersion as Json, capabilities: (hello.result as JsonGroup).capabilities as Json }));

  heading('The model reads / and is sent on');
  const moved = await call('reader', 'read', { address: '/' });

  heading('It reads the orders, and then order 42 whole');
  await call('reader', 'read', { address: moved.moved as string }, true);
  const order = await call('reader', 'read', { address: '/orders/42' }, true);

  heading('It adds a strainer, saying the version it read, and is answered with what changed');
  const added = await call('reader', 'act', { address: '/orders/42', path: ['add'], input: { name: 'Strainer' }, at: order.version as string });

  heading('Arguments that do not fit are refused, with a sentence a model can put right');
  await call('reader', 'act', { address: '/orders/42', path: ['add'], input: { quantity: 0 } });

  heading('Paying cannot be undone, so "act" refuses it and names the other tool');
  await call('reader', 'act', { address: '/orders/42', path: ['pay'] });

  heading('The model asks the desk a question: the action is taken, and the reply is still to come');
  const asked = await call('reader', 'act', { address: '/orders/42', path: ['desk', 'say'], input: { line: 'When does it ship?' }, at: added.version as string });

  heading('A read that waits for the scene to settle is what gives the model its next turn');
  const held = call('reader', 'read', { address: '/orders/42', since: asked.version as string, settled: true });
  await breathe();
  while (shop.writeWord()) await breathe();
  const settled = await held;

  heading('A read that waits while nothing happens is answered when the server\'s longest hold is up');
  const quiet = call('reader', 'read', { address: '/orders/42', since: settled.version as string, wait: 300 });
  await breathe();
  clock.pass(20000);
  await quiet;

  heading('One part of the scene, and a long list by its last row');
  await call('reader', 'read', { address: '/orders/42', part: ['desk', 'lines'], last: 1 }, true);

  heading('The model pays, with the tool for what cannot be undone');
  await call('reader', 'destroy', { address: '/orders/42', path: ['pay'] });

  heading('Paying again is refused with the sentence the action carries');
  await call('reader', 'destroy', { address: '/orders/42', path: ['pay'] });

  heading('The clerk is another seat: the same call sees another scene');
  await call('clerk', 'check', { address: '/orders/42', path: ['ship'] });
  await call('reader', 'check', { address: '/orders/42', path: ['ship'] });

  heading('A scene larger than one answer holds is refused, with what it holds');
  const small = mcp(server, { name: 'shop', version: '0.1.0', most: 600 });
  const large = await small.call('reader', 'read', { address: '/orders/42' });
  console.log(`  refused: ${large?.content[0]?.text ?? ''}`);

  heading('A call that is not the tool\'s is refused as an answer, and a tool that is not there is a protocol error');
  await call('reader', 'act', { address: '/orders/42' });
  await call('reader', 'open', { address: '/orders/42' });
}

main().catch(error => {
  console.log(String(error instanceof Error ? error.stack : error));
});
