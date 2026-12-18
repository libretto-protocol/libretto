// An order drawn as a receipt, with the desk beside it.
import {useState} from 'react'
import {useObjectScene} from '@viliai/libretto/react'
import './presenter.css'

const
    useRun = () => {
        const
            [pending, setPending] = useState(false),
            [error, setError] = useState(''),
            run = async action => {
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

        return {pending, error, run}
    },

    Desk = ({desk, run, pending}) => {
        const [text, setText] = useState('')
        return <section className="receipt-desk">
            <h3>Desk</h3>
            <ol aria-live="polite">{desk.messages.map(message =>
                <li key={message.id}>
                    <strong>{message.speaker}</strong> {message.text}
                </li>,
            )}</ol>
            <form onSubmit={async event => {
                event.preventDefault()
                if (await run(() => desk.say({text}))) setText('')
            }}>
                <label>Message <input value={text}
                    onChange={event => setText(event.target.value)}
                    disabled={pending || !!desk.say.off} required
                    maxLength={desk.say.input.properties.text.maxLength} />
                </label>
                <button disabled={pending || !!desk.say.off}>Say</button>
            </form>
            {desk.say.off && <p className="muted">{desk.say.off}</p>}
        </section>
    },

    Receipt = ({scene, open}) => {
        const
            {order, items, add} = scene,
            paying = order.status === 'open',
            next = paying ? scene.pay : scene.ship,
            {pending, error, run} = useRun()

        return <article className="receipt"
            data-narrow={scene.desk.narrow || undefined}>
            <div className="receipt-main">
                <nav>
                    <button onClick={() => open(scene.customer)}>
                        {scene.customer.title}
                    </button>
                    <button onClick={() => open(scene.orders)}>
                        {scene.orders.title}
                    </button>
                </nav>
                <div className="receipt-head">
                    <span className="receipt-number">Order {order.number}</span>
                    <span className={'pill ' + order.status}>
                        {order.status}
                    </span>
                </div>
                <ul className="receipt-items">{items.map(item =>
                    <li key={item.id}>
                        <span>{item.quantity} ×</span><span>{item.name}</span>
                        <button disabled={pending || !!item.remove.off}
                            onClick={() => run(item.remove)}>Remove</button>
                    </li>,
                )}</ul>
                {!items.length &&
                    <p className="muted">Nothing in the order yet.</p>}
                <div className="receipt-total">
                    <span>Total</span><strong>{order.total}</strong>
                </div>
                <div className="receipt-add">
                    {add.input.properties.name.enum.map(name =>
                        <button key={name} disabled={pending || !!add.off}
                            onClick={() => run(() => add({name}))}>
                            + {name}
                        </button>,
                    )}
                </div>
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
    },

    Orders = ({scene, open}) => <>
        {scene.home && <button onClick={() => open(scene.home)}>
            {scene.home.title}
        </button>}
        {scene.name && <h2>{scene.name}</h2>}
        <ul>{scene.orders.map(order => <li key={order.id}>
            <button onClick={() => open(order.open)}>{order.open.title}</button>
            {' · '}{order.status}
        </li>)}</ul>
    </>

export default function Presenter({app}) {
    const {scene, open, error} = useObjectScene(
        app, () => app.order({}, {number: 42}), {refreshInterval: 1000},
    )

    if (error) return <p>{error}</p>
    if (!scene) return <p>Opening the order…</p>
    return scene.order
        ? <Receipt scene={scene} open={open} />
        : <Orders scene={scene} open={open} />
}
