/**
 * The example shop over HTTP.
 *
 *     node examples/shop/http.ts                      on http://127.0.0.1:8787, or the port PORT says
 *     node examples/shop/http.ts 9000                 on another port
 *     node examples/shop/http.ts /tmp/shop.sock       on a Unix domain socket
 *
 * A request says its seat with `Authorization: Bearer customer` or `Authorization: Bearer clerk`. These are an
 * example's fixed words, not secrets: a real app checks a real credential here. The desk writes its reply a word at
 * a time, three words a second.
 */
import { serve, type After, type SimpleServer } from '../../src/index.ts';
import { SHOP_MAP, openShop, type Seat } from './app.ts';
import { createServer } from 'node:http';
import { handler } from '../../node/http.ts';

const where = process.argv.slice(2).find(word => !word.startsWith('--')) ?? process.env.PORT ?? '8787';
const socket = /^\d+$/.test(where) ? undefined : where;

const after: After = (milliseconds, run) => {
  const timer = setTimeout(run, milliseconds);
  return () => clearTimeout(timer);
};
const shop = openShop(() => server.changed());
// The shop holds every tree to its map while it runs, so that the map cannot drift from the app.
const server: SimpleServer<Seat> = serve(shop.app, { after, checked: true, map: SHOP_MAP });
setInterval(() => { shop.writeWord(); }, 330);

const SEATS: { readonly [token: string]: Seat } = { customer: 'reader', clerk: 'clerk' };
// Node's own server; Libretto gives it only the handler.
const node = createServer(handler(server, {
  seat: headers => SEATS[(headers.authorization ?? '').replace(/^Bearer\s+/i, '')],
  // The shop draws an order its own way in the browser; `--plain` shows the face's own drawing.
  ...(process.argv.includes('--plain') ? {} : { presenters: 'examples/shop/presenters.ts' }),
  // From the map: a plain web API for programs that know nothing of Libretto, with its OpenAPI document.
  map: SHOP_MAP,
}));
if (socket === undefined) node.listen(Number(where), '127.0.0.1');
else node.listen(socket);
process.stderr.write(`The shop is open on ${socket ?? `http://127.0.0.1:${where}`}.\n`);
