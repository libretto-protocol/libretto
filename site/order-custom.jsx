import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {http, libretto, messages} from '@viliai/libretto'
import {useScene} from '@viliai/libretto/react'
import {SceneView, useAddress} from './react-preview.jsx'

export const app = await libretto(messages(), http('/showcase/order/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))
const context = {}
const href = link => '#' + link.to

function Desk({desk, act, pending}) {
    const [line, setLine] = useState('')
    return <section className="receipt-desk">
        <h3>Desk</h3>
        <ol aria-live="polite">{desk.lines.map(message =>
            <li key={message.id}>
                <strong>{message.speaker}</strong> {message.text}
            </li>,
        )}</ol>
        <form onSubmit={async event => {
            event.preventDefault()
            if (await act(['desk', 'say'], {line})) setLine('')
        }}>
            <label>Message <input value={line}
                onChange={event => setLine(event.target.value)}
                disabled={pending || !!desk.say.off} required
                maxLength={desk.say.input.properties.line.maxLength} /></label>
            <button disabled={pending || !!desk.say.off}>Say</button>
        </form>
        {desk.say.off && <p className="muted">{desk.say.off}</p>}
    </section>
}

function Receipt({tree, act, pending}) {
    const {order, items, add} = tree
    const products = add.input.properties.name.enum
    const next = order.status === 'open' ? 'pay' : 'ship'
    return <article className="receipt">
        <nav aria-label="Order navigation">
            <a href={href(tree.customer)}>{tree.customer.title}</a>
            <a href={href(tree.orders)}>{tree.orders.title}</a>
        </nav>
        <div className="receipt-head">
            <span className="receipt-number">Order {order.number}</span>
            <span className={'pill ' + order.status}>{order.status}</span>
        </div>
        <ul className="receipt-items">{items.map(item => <li key={item.id}>
            <span>{item.quantity} ×</span><span>{item.name}</span>
            <button disabled={pending || !!item.remove.off}
                onClick={() => act(['items', item.id, 'remove'])}>Remove</button>
        </li>)}</ul>
        {!items.length && <p className="muted">Nothing in the order yet.</p>}
        <div className="receipt-total">
            <span>Total</span><strong>{order.total}</strong>
        </div>
        <div className="receipt-add">{products.map(name =>
            <button key={name} disabled={pending || !!add.off}
                onClick={() => act(['add'], {name})}>+ {name}</button>,
        )}</div>
        <div className="receipt-next">
            <button className={next === 'pay' ? 'danger' : undefined}
                disabled={pending || !!tree[next].off}
                onClick={() => act([next])}>{next === 'pay' ? 'Pay' : 'Ship'}
            </button>
            {tree[next].off && <span className="muted">{tree[next].off}</span>}
        </div>
        <Desk desk={tree.desk} act={act} pending={pending} />
    </article>
}

function OrderList({orders}) {
    return <ul>{orders.map(order => <li key={order.id}>
        <a href={href(order.open)}>{order.open.title}</a>
        {' · '}{order.status}
    </li>)}</ul>
}

function App() {
    const address = useAddress()
    const scene = useScene(app, context, address)
    return <SceneView key={address} scene={scene}>
        {(tree, act, pending) => tree.order
            ? <Receipt tree={tree} act={act} pending={pending} />
            : <>
                {tree.home && <p><a href={href(tree.home)}>{tree.home.title}</a></p>}
                {tree.name && <h2>{tree.name}</h2>}
                <OrderList orders={tree.orders} />
            </>}
    </SceneView>
}

createRoot(document.querySelector('main')).render(<App />)
