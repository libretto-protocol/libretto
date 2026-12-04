/**
 * The shop's own drawing of an order, for the browser face: a receipt, with the products as buttons and the desk
 * beside it. It is a presenter (web/face.ts): it is given the order's tree and nothing else, and everything it lets a
 * person do is an action of that tree, done with `act`, which the terminal, a model and a program can do too. What it
 * does not draw itself, the desk's talk, it hands back to the face with `draw`.
 *
 * A server loads it for the browser with `serveHttp(server, { presenters: 'examples/shop/presenters.ts', … })`.
 */
import { h, type Presented } from '../../web/face.ts';
import { present } from '../../web/present.ts';

type Item = { id: string; name: string; quantity: number; remove: { off?: string } };
type Action = { title?: string; description?: string; off?: string; input?: { properties?: { name?: { oneOf?: Array<{ const: string; title: string }> } } } };
type Order = { order: { number: number; status: string; total: string }; items: Item[]; add: Action; pay?: Action; ship?: Action; desk: unknown };

/** The receipt's own look, which the app brings with it: nothing of the face's palette. */
const LOOK = `
.receipt {
  --paper: #fff4d6; --ink: #2b1d0e; --faint: #8a6d45; --stamp: #e0245e; --mint: #0f9d8a; --rule: #d9b98a;
  font-family: "Courier New", ui-monospace, monospace; color: var(--ink); background: var(--paper);
  background-image: repeating-linear-gradient(0deg, transparent 0 27px, rgba(217, 185, 138, .25) 27px 28px);
  border: 2px solid var(--ink); border-radius: 4px; box-shadow: 6px 6px 0 var(--stamp);
  padding: 20px 20px 16px; display: grid; gap: 14px; transform: rotate(-.4deg); margin: 6px 6px 14px 0;
}
.receipt-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px dashed var(--ink); padding-bottom: 10px; }
.receipt-number { font: 900 22px/1 "Arial Black", "Helvetica Neue", system-ui, sans-serif; letter-spacing: .02em; text-transform: uppercase; }
.receipt .pill { font: 700 12px/1 "Courier New", monospace; text-transform: uppercase; letter-spacing: .12em; padding: 6px 10px; border: 2px solid var(--stamp); color: var(--stamp); border-radius: 2px; transform: rotate(4deg); }
.receipt .pill.paid, .receipt .pill.shipped { border-color: var(--mint); color: var(--mint); }
.receipt-items { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.receipt-items li { display: grid; grid-template-columns: 3em 1fr auto; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px dotted var(--rule); }
.receipt-total { display: flex; justify-content: space-between; font: 900 20px/1.2 "Arial Black", "Helvetica Neue", system-ui, sans-serif; border-top: 2px solid var(--ink); padding-top: 10px; }
.receipt-add { display: flex; flex-wrap: wrap; gap: 8px; }
.receipt-next { display: flex; gap: 12px; align-items: center; }
.receipt button { font: 700 13px "Courier New", monospace; border-radius: 0; cursor: pointer; padding: 6px 12px; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); box-shadow: 3px 3px 0 var(--ink); }
.receipt button:hover:not(:disabled) { background: var(--ink); color: var(--paper); }
.receipt button.danger { background: var(--stamp); color: #fff; border-color: var(--ink); }
.receipt button:disabled { opacity: .4; box-shadow: none; cursor: not-allowed; }
.receipt .muted { color: var(--faint); }
.receipt-desk { transform: rotate(.4deg); }
.receipt-desk .part h3 { display: none; }
`;

/** Puts the receipt's look into the page once. */
function bringLook(): void {
  if (document.getElementById('shop-receipt-look') !== null) return;
  const element = document.createElement('style');
  element.id = 'shop-receipt-look';
  element.textContent = LOOK;
  document.head.append(element);
}

function receipt(scene: Presented): Node {
  bringLook();
  const order = scene.node as unknown as Order;
  const products = order.add.input?.properties?.name?.oneOf ?? [];
  const button = (label: string, run: () => void, off?: string, kind = ''): HTMLElement => {
    const element = h('button', { type: 'button', class: kind, disabled: off !== undefined, title: off }, label);
    element.addEventListener('click', run);
    return element;
  };
  const next = order.pay ?? order.ship;
  const nextPath = order.pay === undefined ? ['ship'] : ['pay'];
  return h('div', { class: 'receipt' },
    h('div', { class: 'receipt-head' },
      h('span', { class: 'receipt-number' }, `Order ${order.order.number}`),
      h('span', { class: `pill ${order.order.status}` }, order.order.status)),
    h('ul', { class: 'receipt-items' }, ...order.items.map(item => h('li', {},
      h('span', { class: 'quantity' }, `${item.quantity} ×`),
      h('span', { class: 'name' }, item.name),
      button('Remove', () => { void scene.act(['items', item.id, 'remove']); }, item.remove.off)))),
    order.items.length === 0 ? h('p', { class: 'muted' }, 'Nothing in the order yet.') : undefined,
    h('div', { class: 'receipt-total' }, h('span', {}, 'Total'), h('strong', {}, order.order.total)),
    h('div', { class: 'receipt-add' }, ...products.map(product => button(`+ ${product.title}`, () => { void scene.act(['add'], { name: product.const }); }, order.add.off))),
    next === undefined ? undefined : h('div', { class: 'receipt-next' },
      button(next.title ?? (order.pay === undefined ? 'Ship' : 'Pay'), () => { void scene.act(nextPath); }, next.off, order.pay === undefined ? '' : 'danger'),
      next.off === undefined ? undefined : h('span', { class: 'muted' }, next.off)),
    h('div', { class: 'receipt-desk' }, scene.draw('desk', scene.tree.desk as never, ['desk'])));
}

present('/orders/{number}', receipt);
