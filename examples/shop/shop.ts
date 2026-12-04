/**
 * A small shop, as an example of an app: the order of spec 4.4, the list of orders it is opened from, the customer
 * it belongs to, and a desk to talk to, whose reply is written word by word.
 *
 * The app is one function: what a seat sees at an address now. Two seats use it. The reader is the customer, who
 * sees their own orders and may pay. The clerk is the shop, who sees every order and may ship. What each action does
 * is attached to it where the tree is built.
 *
 * Nothing here knows of a transport, a version or a difference. The server in the library makes those.
 */
import { action, link, talk, type App, type Built, type BuiltObject, type JsonGroup, type Outcome } from '../../src/index.ts';

export type Seat = 'reader' | 'clerk';

interface Item { id: string; name: string; quantity: number; cents: number }
interface Line { id: string; speaker: string; text: string; status: 'writing' | 'said'; by?: Seat; ai?: true }
interface Order {
  number: number;
  customer: number;
  status: 'open' | 'paid' | 'shipped';
  items: Item[];
  lines: Line[];
  /** The desk's reply that is being written: its words, and how many of them are out. */
  reply?: { words: string[]; written: number; line?: Line };
}

/** The reader is customer 7. */
const READER = 7;
const CUSTOMERS: { readonly [number: string]: string } = { 7: 'A. Reader', 8: 'B. Writer' };
const PRICES: { readonly [name: string]: number } = { 'Tea, 250 g': 950, Teapot: 1900, Strainer: 450 };

const money = (cents: number): string => `${(cents / 100).toFixed(2)} EUR`;
const total = (order: Order): string => money(order.items.reduce((sum, item) => sum + item.quantity * item.cents, 0));

export interface Shop {
  /** The app, for a server. */
  readonly app: App<Seat>;
  /** Writes the next word of a reply that is being written. It answers whether there was one to write. */
  writeWord(): boolean;
}

/** Opens the shop. `changed` is called whenever its state changes without a seat acting, as when a word of a reply is written. */
export function openShop(changed: () => void = () => {}): Shop {
  const orders = new Map<number, Order>([
    [41, { number: 41, customer: 8, status: 'paid', items: [{ id: 'c2', name: 'Strainer', quantity: 1, cents: 450 }], lines: [] }],
    [42, { number: 42, customer: READER, status: 'open', items: [{ id: 'a1', name: 'Tea, 250 g', quantity: 2, cents: 950 }, { id: 'b7', name: 'Teapot', quantity: 1, cents: 1900 }], lines: [] }],
  ]);
  let nextItem = 1;
  let nextLine = 1;

  const mine = (seat: Seat, order: Order): boolean => seat === 'clerk' || order.customer === READER;

  const orderScene = (seat: Seat, order: Order): BuiltObject => {
    const closed = order.status === 'open' ? undefined : 'The order is already paid.';
    return {
      order: { number: order.number, status: order.status, total: total(order) },
      customer: link(`/customers/${order.customer}`, { name: CUSTOMERS[order.customer] }),
      items: order.items.map(item => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        remove: action({ description: 'Takes this item out of the order.', off: closed }, () => {
          order.items = order.items.filter(each => each !== item);
        }),
      })),
      add: action({
        title: 'Add an item',
        description: 'Adds an item to the order.',
        input: {
          type: 'object',
          properties: { name: { type: 'string', oneOf: Object.keys(PRICES).map(product => ({ const: product, title: `${product}, ${money(PRICES[product] as number)}` })) }, quantity: { type: 'integer', minimum: 1 } },
          required: ['name'],
        },
        output: { type: 'object', properties: { id: { type: 'string' } } },
        off: closed,
      }, (input: JsonGroup): Outcome => {
        const { name, quantity } = input as { readonly name: string; readonly quantity?: number };
        const cents = PRICES[name];
        // Only doing the action finds this, so it is refused here and not by the schema.
        if (cents === undefined) return { refused: `The shop does not sell ${name}.`, code: 'unknown' };
        const id = `n${nextItem++}`;
        order.items.push({ id, name, quantity: quantity ?? 1, cents });
        return { value: { id } };
      }),
      // An action that does not apply to a seat at all is absent: only the customer pays, and only the shop ships.
      pay: seat !== 'reader' ? undefined : action({
        description: 'Pays for the order.',
        effect: 'destroy',
        off: closed ?? (order.items.length === 0 ? 'The order is empty.' : undefined),
      }, () => {
        order.status = 'paid';
      }),
      ship: seat !== 'clerk' ? undefined : action({
        description: 'Sends the order to the customer.',
        off: order.status === 'open' ? 'The order is not paid yet.' : order.status === 'shipped' ? 'The order is already on its way.' : undefined,
      }, () => {
        order.status = 'shipped';
      }),
      desk: talk({
        lines: order.lines.map((line): Built => ({
          id: line.id,
          speaker: line.speaker,
          text: line.text,
          status: line.status,
          own: line.by === seat ? true : undefined,
          ai: line.ai,
        })),
        say: action({
          description: 'Asks the shop\'s desk a question about this order.',
          input: { type: 'object', properties: { line: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['line'] },
          off: order.reply === undefined ? undefined : 'The desk is answering.',
        }, (input: JsonGroup) => {
          const { line } = input as { readonly line: string };
          order.lines.push({ id: `l${nextLine++}`, speaker: seat === 'clerk' ? 'Clerk' : CUSTOMERS[order.customer] as string, text: line, status: 'said', by: seat });
          const answer = order.status === 'open' ? 'It ships once the order is paid.' : order.status === 'paid' ? 'It ships on the next working day.' : 'It is on its way.';
          // The answer says that the action was taken. The reply it causes comes later, word by word.
          order.reply = { words: answer.split(' '), written: 0 };
        }),
      }),
      orders: link('/orders'),
    };
  };

  const app: App<Seat> = (address, seat) => {
    if (address === '/') return { moved: '/orders' };
    if (address === '/orders') {
      return {
        tree: {
          orders: [...orders.values()].filter(order => mine(seat, order)).map(order => ({
            id: String(order.number),
            number: order.number,
            status: order.status,
            total: total(order),
            open: link(`/orders/${order.number}`),
          })),
          start: action({ title: 'Start an order', description: 'Starts a new, empty order and goes to it.' }, (): Outcome => {
            const number = Math.max(...orders.keys()) + 1;
            orders.set(number, { number, customer: seat === 'clerk' ? 8 : READER, status: 'open', items: [], lines: [] });
            return { moved: `/orders/${number}` };
          }),
        },
      };
    }
    const order = /^\/orders\/(\d+)$/.exec(address);
    if (order !== null) {
      const found = orders.get(Number(order[1]));
      if (found === undefined) return { refused: `There is no order ${order[1]}.`, code: 'gone' };
      if (!mine(seat, found)) return { refused: 'That order is another customer\'s.', code: 'forbidden' };
      return { tree: orderScene(seat, found), busy: found.reply !== undefined };
    }
    const customer = /^\/customers\/(\d+)$/.exec(address);
    if (customer !== null && CUSTOMERS[customer[1] as string] !== undefined) {
      if (seat !== 'clerk' && Number(customer[1]) !== READER) return { refused: 'That is another customer.', code: 'forbidden' };
      return { tree: { name: CUSTOMERS[customer[1] as string], orders: link('/orders') } };
    }
    return { refused: `There is no scene at ${address}.`, code: 'gone' };
  };

  const writeWord = (): boolean => {
    for (const order of orders.values()) {
      const { reply } = order;
      if (reply === undefined) continue;
      const word = reply.words[reply.written++] as string;
      // A reply is a line from its first word, and keeps one id to its end.
      if (reply.line === undefined) {
        reply.line = { id: `l${nextLine++}`, speaker: 'Desk', text: word, status: 'writing', ai: true };
        order.lines.push(reply.line);
      } else reply.line.text += ` ${word}`;
      if (reply.written === reply.words.length) {
        reply.line.status = 'said';
        delete order.reply;
      }
      changed();
      return true;
    }
    return false;
  };

  return { app, writeWord };
}
