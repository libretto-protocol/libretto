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

function receipt(scene: Presented): Node {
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
      button('Remove', () => { void scene.act(['items', item.id, 'remove']); }, item.remove.off, 'quiet')))),
    order.items.length === 0 ? h('p', { class: 'muted' }, 'Nothing in the order yet.') : undefined,
    h('div', { class: 'receipt-total' }, h('span', {}, 'Total'), h('strong', {}, order.order.total)),
    h('div', { class: 'receipt-add' }, ...products.map(product => button(`+ ${product.title}`, () => { void scene.act(['add'], { name: product.const }); }, order.add.off, 'quiet'))),
    next === undefined ? undefined : h('div', { class: 'receipt-next' },
      button(next.title ?? (order.pay === undefined ? 'Ship' : 'Pay'), () => { void scene.act(nextPath); }, next.off, order.pay === undefined ? '' : 'danger'),
      next.off === undefined ? undefined : h('span', { class: 'muted' }, next.off)),
    h('div', { class: 'receipt-desk' }, scene.draw('desk', scene.tree.desk as never, ['desk'])));
}

present('/orders/{number}', receipt);
