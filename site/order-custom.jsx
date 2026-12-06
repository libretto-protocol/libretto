import {useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {HashRouter, Link, Navigate, useLocation, useNavigate} from 'react-router'
import {http, libretto, messages} from '@viliai/libretto'
import {useScene} from '@viliai/libretto/react'

const app = await libretto(messages(), http('/showcase/order/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))
const context = {}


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
            <Link to={tree.customer.to}>{tree.customer.title}</Link>
            <Link to={tree.orders.to}>{tree.orders.title}</Link>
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
        <Link to={order.open.to}>{order.open.title}</Link>
        {' · '}{order.status}
    </li>)}</ul>
}

function SceneView({scene, children}) {
    if (scene.status === 'moved') return <Navigate to={scene.to} replace />
    if (scene.status === 'error') return <p role="alert">{scene.sentence}</p>
    if (scene.status !== 'ready') return <p role="status">Opening scene…</p>
    return <Actions scene={scene}>{children}</Actions>
}

function Actions({scene, children}) {
    const navigate = useNavigate()
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    async function act(path, input) {
        setPending(true)
        setError('')
        try {
            const answer = await scene.act(path, input)
            if (!answer.taken) setError(answer.sentence)
            else if (answer.moved) navigate(answer.moved)
            return answer.taken
        } catch (error) {
            setError(error.message)
            return false
        } finally {
            setPending(false)
        }
    }
    return <>{children(scene.tree, act, pending)}
        {error && <p role="alert">{error}</p>}
    </>
}

function App({address}) {
    const scene = useScene(app, context, address, {refreshInterval: 1000})
    return <>
        {scene.refreshError && <p role="alert">{scene.refreshError}</p>}
        <SceneView key={address} scene={scene}>
            {(tree, act, pending) => tree.order
                ? <Receipt tree={tree} act={act} pending={pending} />
                : <>
                    {tree.home && <p><Link to={tree.home.to}>{tree.home.title}</Link></p>}
                    {tree.name && <h2>{tree.name}</h2>}
                    <OrderList orders={tree.orders} />
                </>}
        </SceneView>
    </>
}

function Preview() {
    const {pathname: address, key} = useLocation()
    const firstEntry = useRef(key)
    const navigate = useNavigate()

    return <>
        <link rel="stylesheet" href="/site/site.css" precedence="base" />
        <link rel="stylesheet" href="/site/order-custom.css"
            precedence="presenter" />
        <header className="scene-bar">
            <button type="button" aria-label="Back"
                disabled={key === firstEntry.current || key === 'default'}
                onClick={() => navigate(-1)}>←</button>
            <code>{address}</code>
        </header>
        <main aria-label="Scene"><App address={address} /></main>
    </>
}

createRoot(document.getElementById('root')).render(
    <HashRouter><Preview /></HashRouter>,
)
