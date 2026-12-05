/**
 * The example shop, as a React team would write its client: its own components, its own look, its own routes. What it
 * shows and what can be done come from the shop's scenes. No business rule is copied here: a button is disabled
 * because its action is `off`, with the server's own sentence, and a form is checked by the server as it is typed.
 */
import { createContext, memo, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { ActAnswer } from '@viliai/libretto';
import { choicesOf, useScene, type Action, type Link } from './libretto.ts';

// The scenes this client draws, typed as its developers know them. The map (SHOP_MAP) says the same for the server.
type Item = { id: string; name: string; quantity: number; remove: Action };
type Line = { id: string; speaker?: string; text: string; status: 'writing' | 'said' | 'failed' | 'cut'; own?: boolean; ai?: boolean };
type OrderScene = {
  order: { number: number; status: string; total: string };
  customer: Link & { name: string };
  items: Item[];
  add: Action;
  pay?: Action;
  desk: { $: 'talk'; lines: Line[]; say?: Action };
  orders: Link;
};
type OrdersScene = {
  orders: Array<{ id: string; number: number; status: string; total: string; open: Link }>;
  start: Action;
};

/**
 * The address shown. On its own page it is kept in the URL's hash, so that back and forward work; inside another
 * page, as in the showcase, it is kept in memory and leaves that page's URL alone.
 */
function useAddress(inHash: boolean): [string, (address: string) => void] {
  const read = () => (inHash ? location.hash.slice(1) : '') || '/orders';
  const [address, setAddress] = useState(read);
  useEffect(() => {
    if (!inHash) return;
    const changed = () => setAddress(read());
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  }, [inHash]);
  return [address, next => { if (inHash) location.hash = next; else setAddress(next); }];
}

const GoContext = createContext<(address: string) => void>(() => {});
/** A link to another scene of the app. */
function To({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const go = useContext(GoContext);
  return <a className={className} href={`#${to}`} onClick={event => { event.preventDefault(); go(to); }}>{children}</a>;
}

export function App({ inHash = true }: { inHash?: boolean }) {
  const [address, go] = useAddress(inHash);
  return (
    <GoContext.Provider value={go}>
      <div className="shop">
        <header><To to="/orders">Tea &amp; Pots</To><span>a React client of a Libretto app</span></header>
        {address.startsWith('/orders/') ? <OrderPage key={address} address={address} go={go} /> : <OrdersPage go={go} />}
      </div>
    </GoContext.Provider>
  );
}

/** Follows an act's `moved`: the reader went to another address, and the page goes with it. */
function useFollow(scene: { address: string }, address: string, go: (address: string) => void) {
  useEffect(() => { if (scene.address !== address) go(scene.address); }, [scene.address, address, go]);
}

function OrdersPage({ go }: { go: (address: string) => void }) {
  const scene = useScene<OrdersScene>('/orders');
  useFollow(scene, '/orders', go);
  if (scene.refusal !== undefined) return <p className="refusal">{scene.refusal}</p>;
  if (scene.tree === undefined) return <p className="quiet">Loading…</p>;
  return (
    <main>
      <h1>Your orders</h1>
      <ul className="orders">
        {scene.tree.orders.map(order => (
          <li key={order.id}>
            <To to={order.open.to}>Order {order.number}</To>
            <span className={`status ${order.status}`}>{order.status}</span>
            <span>{order.total}</span>
          </li>
        ))}
      </ul>
      {/* Its answer says `moved`: the new order's address. */}
      <ActButton action={scene.tree.start} onAct={() => scene.act(['start'])}>Start an order</ActButton>
    </main>
  );
}

function OrderPage({ address, go }: { address: string; go: (address: string) => void }) {
  const scene = useScene<OrderScene>(address);
  useFollow(scene, address, go);
  if (scene.refusal !== undefined) return <p className="refusal">{scene.refusal}</p>;
  if (scene.tree === undefined) return <p className="quiet">Loading…</p>;
  const { order, customer, items, add, pay, desk } = scene.tree;
  return (
    <main>
      <To className="back" to={scene.tree.orders.to}>← All orders</To>
      <h1>Order {order.number} <span className={`status ${order.status}`}>{order.status}</span></h1>
      <p className="quiet">For {customer.name}</p>

      <table className="items">
        <tbody>
          {items.map(item => <ItemRow key={item.id} item={item} onRemove={() => scene.act(['items', item.id, 'remove'])} />)}
        </tbody>
        <tfoot><tr><td>Total</td><td /><td>{order.total}</td></tr></tfoot>
      </table>

      <AddForm action={add} check={input => scene.check(['add'], input)} act={input => scene.act(['add'], input)} />

      {/* Absent for a seat that cannot pay at all; there but off while it cannot pay now. */}
      {pay !== undefined && <ActButton action={pay} onAct={() => scene.act(['pay'])} primary>Pay {order.total}</ActButton>}

      <Desk desk={desk} busy={scene.busy} say={line => scene.act(['desk', 'say'], { line })} />
    </main>
  );
}

/**
 * One row. `memo` skips it when its item is the same object as before, which it is whenever the change was elsewhere:
 * a difference applied by the reader shares every part of the tree it did not touch.
 */
const ItemRow = memo(function ItemRow({ item, onRemove }: { item: Item; onRemove: () => void }) {
  return (
    <tr>
      <td>{item.name}</td>
      <td>× {item.quantity}</td>
      <td><button className="link" disabled={item.remove.off !== undefined} title={item.remove.off ?? item.remove.description} onClick={onRemove}>Remove</button></td>
    </tr>
  );
}, (was, now) => was.item === now.item);

/** A button for an action: disabled with the server's sentence while it is off, and asked about first where it cannot be undone. */
function ActButton({ action, onAct, primary, children }: { action: Action; onAct: () => Promise<ActAnswer>; primary?: boolean; children: ReactNode }) {
  const [refused, setRefused] = useState<string | undefined>();
  const press = async () => {
    if (action.effect === 'destroy' && !confirm(`${action.description ?? 'This'} It cannot be undone.`)) return;
    const answer = await onAct();
    setRefused(answer.taken ? undefined : answer.sentence);
  };
  return (
    <div className="act">
      <button className={primary ? 'primary' : undefined} disabled={action.off !== undefined} title={action.description} onClick={() => void press()}>{children}</button>
      {action.off !== undefined && <span className="quiet">{action.off}</span>}
      {refused !== undefined && <span className="refusal">{refused}</span>}
    </div>
  );
}

/** The add form: its choices come from the action's schema, and the server checks it as it is filled. */
function AddForm({ action, check, act }: { action: Action; check: (input: { name: string; quantity: number }) => Promise<{ ok: boolean; issues?: Record<string, string> }>; act: (input: { name: string; quantity: number }) => Promise<ActAnswer> }) {
  const choices = choicesOf(action, 'name');
  const [name, setName] = useState(choices[0]?.value ?? '');
  const [quantity, setQuantity] = useState(1);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<string | undefined>();

  useEffect(() => {
    let current = true;
    void check({ name, quantity }).then(answer => { if (current) setIssues(answer.ok ? {} : answer.issues ?? {}); });
    return () => { current = false; };
  }, [name, quantity, check]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const answer = await act({ name, quantity });
    setRefused(answer.taken ? undefined : answer.sentence);
  };
  return (
    <form className="add" onSubmit={event => void submit(event)}>
      <select value={name} onChange={event => setName(event.target.value)} disabled={action.off !== undefined}>
        {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.title}</option>)}
      </select>
      <input type="number" value={quantity} onChange={event => setQuantity(Number(event.target.value))} disabled={action.off !== undefined} aria-label="Quantity" />
      <button disabled={action.off !== undefined || Object.keys(issues).length > 0}>{action.title ?? 'Add'}</button>
      {Object.values(issues).map(issue => <span key={issue} className="refusal">{issue}</span>)}
      {refused !== undefined && <span className="refusal">{refused}</span>}
    </form>
  );
}

/** The order's desk: a talk whose reply grows word by word, as the server writes it. */
function Desk({ desk, busy, say }: { desk: OrderScene['desk']; busy: boolean; say: (line: string) => Promise<ActAnswer> }) {
  const [line, setLine] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const answer = await say(line);
    if (answer.taken) setLine('');
  };
  return (
    <section className="desk">
      <h2>Ask the desk {busy && <span className="quiet">· writing</span>}</h2>
      <ol>
        {desk.lines.map(each => (
          <li key={each.id} className={each.own ? 'own' : undefined}>
            <b>{each.speaker ?? 'Shop'}</b> {each.text}{each.status === 'writing' && <span className="caret">▍</span>}
          </li>
        ))}
      </ol>
      {desk.say !== undefined && (
        <form onSubmit={event => void submit(event)}>
          <input value={line} onChange={event => setLine(event.target.value)} placeholder="When does it ship?" disabled={desk.say.off !== undefined} />
          <button disabled={desk.say.off !== undefined || line.trim() === ''} title={desk.say.off}>Send</button>
        </form>
      )}
    </section>
  );
}
