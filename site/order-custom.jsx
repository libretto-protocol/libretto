import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {libretto} from '@viliai/libretto'
import {useObjectScene} from '@viliai/libretto/react'

const app = await libretto(location.origin + '/showcase/order/messages', {
    headers: {'showcase-door': 'custom-presenter'},
})
const objects = app.toObjects()
const start = () => objects.order({}, {number: 42})

function Desk({desk, run, pending}) {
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
            if (await run(() => desk.say({line}))) setLine('')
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

function Receipt({scene, open}) {
    const {order, items, add} = scene
    const products = add.input.properties.name.enum
    const paying = order.status === 'open'
    const next = paying ? scene.pay : scene.ship
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')

    async function run(action) {
        setPending(true)
        setError('')
        try {
            const answer = await action()
            if (!answer.taken) setError(answer.sentence)
            return answer.taken
        } catch (error) {
            setError(error.message)
            return false
        } finally {
            setPending(false)
        }
    }

    return <article className="receipt" data-narrow={scene.desk.narrow || undefined}>
        <div className="receipt-main">
            <nav>
                <button onClick={() => open(scene.customer)}>
                    {scene.customer.title}
                </button>
                <button onClick={() => open(scene.orders)}>{scene.orders.title}</button>
            </nav>
            <div className="receipt-head">
                <span className="receipt-number">Order {order.number}</span>
                <span className={'pill ' + order.status}>{order.status}</span>
            </div>
            <ul className="receipt-items">{items.map(item => <li key={item.id}>
                <span>{item.quantity} ×</span><span>{item.name}</span>
                <button disabled={pending || !!item.remove.off}
                    onClick={() => run(item.remove)}>Remove</button>
            </li>)}</ul>
            {!items.length && <p className="muted">Nothing in the order yet.</p>}
            <div className="receipt-total">
                <span>Total</span><strong>{order.total}</strong>
            </div>
            <div className="receipt-add">{products.map(name =>
                <button key={name} disabled={pending || !!add.off}
                    onClick={() => run(() => scene.add({name}))}>+ {name}</button>,
            )}</div>
            <div className="receipt-next">
                <button className={paying ? 'danger' : undefined}
                    disabled={pending || !!next.off}
                    onClick={() => run(next)}>{paying ? 'Pay' : 'Ship'}
                </button>
                {next.off && <span className="muted">{next.off}</span>}
            </div>
            {error && <p>{error}</p>}
        </div>
        <Desk desk={scene.desk.value} run={run} pending={pending} />
    </article>
}

function Scene({scene, open}) {
    if (scene.order) return <Receipt scene={scene} open={open} />
    return <>
        {scene.home && <button onClick={() => open(scene.home)}>
            {scene.home.title}
        </button>}
        {scene.name && <h2>{scene.name}</h2>}
        <ul>{scene.orders.map(order => <li key={order.id}>
            <button onClick={() => open(order.open)}>{order.open.title}</button>
            {' · '}{order.status}
        </li>)}</ul>
    </>
}

function App() {
    const {scene, open, error} = useObjectScene(
        objects, start, {refreshInterval: 1000},
    )
    return <>
        <link rel="stylesheet" href="/site/site.css" precedence="base" />
        <link rel="stylesheet" href="/site/order-custom.css"
            precedence="presenter" />
        <main>
            {error && <p>{error}</p>}
            {scene && <Scene scene={scene} open={open} />}
            {!scene && !error && <p>Opening scene…</p>}
        </main>
    </>
}

createRoot(document.getElementById('root')).render(<App />)
