/**
 * The example shop as a server of the Model Context Protocol, for a real host to start as a program.
 *
 *     node examples/shop/stdio.ts            the customer's seat
 *     node examples/shop/stdio.ts clerk      the shop's seat
 *
 * The process serves that one seat. The desk writes its reply a word at a time, three words a second, so a read that
 * waits has something to wait for. The shop's state lasts as long as the process.
 */
import { mcp, serve, type After, type SimpleServer } from '../../src/index.ts';
import { SHOP_MAP, openShop, type Seat } from './app.ts';
import { serveStdio } from '../../node/stdio.ts';
import { faceApp } from '../../node/face-app.ts';

const seat: Seat = process.argv[2] === 'clerk' ? 'clerk' : 'reader';

const after: After = (milliseconds, run) => {
  const timer = setTimeout(run, milliseconds);
  return () => clearTimeout(timer);
};
const shop = openShop(() => server.changed());
const server: SimpleServer<Seat> = serve(shop.app, { after, checked: true, map: SHOP_MAP });
const binding = mcp(server, {
  // From the map, each action of every scene is also a tool of its own.
  map: SHOP_MAP,
  name: 'libretto-shop',
  version: '0.1.0',
  title: 'A small shop',
  // The face as a page the host draws in the conversation, with the shop's own presenters: the tool `show`.
  face: await faceApp({ presenters: 'examples/shop/presenters.ts' }),
  instructions: `A small shop, as an example. You are ${seat === 'clerk' ? 'the shop\'s clerk: you see every order and may ship one' : 'a customer: you see your own orders and may pay for one'}. Each order has a desk to ask.`,
});

// The desk's reply comes a word at a time, whether or not anyone is reading.
const desk = setInterval(() => { shop.writeWord(); }, 330);

process.stderr.write(`The shop is open for the ${seat === 'clerk' ? 'clerk' : 'customer'}, over input and output.\n`);
await serveStdio(message => binding.handle(seat, message));
clearInterval(desk);
