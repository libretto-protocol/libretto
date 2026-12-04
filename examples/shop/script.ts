/**
 * A seat's walk through the shop, printed: what it reads, and what changed after it acts.
 *
 * The script touches the app only through a server's three requests and a reader, and every request and answer
 * passes between them as JSON text, as a binding would carry it. It uses no timer: the server's waits run on a clock
 * that the script moves by hand, so the script prints the same every time, in any engine that has `console.log`.
 *
 * Run it with `node examples/shop/script.ts`.
 */
import { Reader, actions, at, get, overText, pretty, serve, writeJson, type ActAnswer, type After, type Json, type Seen, type SimpleServer } from '../../src/index.ts';
import { openShop, type Seat } from './shop.ts';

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
const show = (value: Json | undefined): string => value === undefined ? 'nothing' : pretty(writeJson(value));

function printSeen(seen: Seen): void {
  if (seen.refusal !== undefined) {
    console.log(`refused: ${writeJson(seen.refusal)}`);
    return;
  }
  const how = seen.changes === undefined ? (seen.reread ? 'whole, after a difference that did not fit' : 'whole') : seen.changes.length === 0 ? 'nothing changed' : `${seen.changes.length} ${seen.changes.length === 1 ? 'change' : 'changes'}`;
  console.log(`${seen.address} at version ${seen.version}: ${how}${seen.busy ? ', more is coming' : ''}`);
  for (const change of seen.changes ?? []) console.log(`  ${writeJson(change)}`);
}

function printAct(answer: ActAnswer): void {
  if (!answer.taken) {
    console.log(`refused: ${writeJson(answer)}`);
    return;
  }
  const { changes, ...rest } = answer;
  console.log(`taken: ${writeJson(rest)}`);
  for (const change of changes ?? []) console.log(`  ${writeJson(change)}`);
}

async function main(): Promise<void> {
  const clock = handClock();
  // The shop tells the server when its state changes on its own, so that a read the server holds looks again.
  const shop = openShop(() => server.changed());
  const server: SimpleServer<Seat> = serve(shop.app, { after: clock.after, checked: true });
  const reader = new Reader(overText(server.seat('reader')), '/');

  heading('The reader opens the shop at / and is sent on to its orders');
  printSeen(await reader.read());
  console.log(show(reader.tree));

  heading('The reader follows the link of order 42 and reads it whole');
  reader.open(at(reader.tree as Json, ['orders', '42', 'open', 'to']) as string);
  printSeen(await reader.read());
  console.log(show(reader.tree));

  heading('What the reader can do there, each action by its path');
  for (const { path, action } of actions(reader.tree as Json)) console.log(`${JSON.stringify(path)}${get(action, 'off') === undefined ? '' : `  (off: ${get(action, 'off')})`}`);

  heading('A check of "add" with a quantity of 0 and no name changes nothing and says what does not fit');
  console.log(writeJson(await reader.check(['add'], { quantity: 0 })));

  heading('The reader adds a strainer');
  printAct(await reader.act(['add'], { name: 'Strainer', quantity: 1 }));

  heading('The reader takes the teapot out, an action named through its row');
  printAct(await reader.act(['items', 'b7', 'remove']));

  heading('The reader asks for something the shop does not sell, which only doing the action finds');
  printAct(await reader.act(['add'], { name: 'Kettle' }));

  heading('The reader asks the desk a question: the action is taken, and the reply is still to come');
  printAct(await reader.act(['desk', 'say'], { line: 'When does it ship?' }));

  heading('A read that waits is held until the first word of the reply is written');
  let held = reader.read({ wait: 30 });
  await breathe();
  shop.writeWord();
  printSeen(await held);

  heading('The next word is added to the same line');
  held = reader.read({ wait: 30 });
  await breathe();
  shop.writeWord();
  printSeen(await held);

  heading('A read that waits five seconds while nothing happens is answered when the time is up');
  held = reader.read({ wait: 5 });
  await breathe();
  clock.pass(5000);
  printSeen(await held);

  heading('A read that waits for the scene to settle is answered once, when the reply is finished');
  held = reader.read({ settled: true, wait: 60 });
  await breathe();
  while (shop.writeWord()) await breathe();
  printSeen(await held);
  console.log(show(get(reader.tree as never, 'desk')));

  heading('The reader pays');
  printAct(await reader.act(['pay']));

  heading('Paying again is refused with the sentence the action carries');
  printAct(await reader.act(['pay']));

  heading('The clerk reads the same order: no "pay", a "ship", and no line of its own');
  const clerk = new Reader(overText(server.seat('clerk')), reader.address);
  printSeen(await clerk.read());
  for (const { path, action } of actions(clerk.tree as Json)) console.log(`${JSON.stringify(path)}${get(action, 'off') === undefined ? '' : `  (off: ${get(action, 'off')})`}`);
  console.log(show(at(clerk.tree as Json, ['desk', 'lines', 'l1'])));

  heading('The clerk ships the order, and the reader\'s next read brings the change');
  printAct(await clerk.act(['ship']));
  printSeen(await reader.read());

  heading('The server forgets everything: a reader that is up to date is still told that nothing changed');
  server.forget();
  printSeen(await reader.read());

  heading('And a reader at a version the server no longer has is answered with the whole tree');
  printAct(await clerk.act(['desk', 'say'], { line: 'Shipped today.' }));
  while (shop.writeWord()) await breathe();
  server.forget();
  printSeen(await reader.read());

  heading('A scene that is another customer\'s, and one that is not there');
  reader.open('/orders/41');
  printSeen(await reader.read());
  reader.open('/orders/99');
  printSeen(await reader.read());

  heading('An action that takes the seat elsewhere: the reader starts an order and reads where it was sent');
  reader.open('/orders');
  await reader.read();
  printAct(await reader.act(['start']));
  printSeen(await reader.read());
  console.log(show(reader.tree));
}

main().catch(error => {
  console.log(String(error instanceof Error ? error.stack : error));
});
