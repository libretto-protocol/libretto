import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {http, libretto, messages} from '@viliai/libretto'
import {useObjectScene} from '@viliai/libretto/react'

const app = await libretto(messages(), http('/showcase/counter/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))
const objects = app.toObjects()
const start = () => objects.home({})

function Counter({scene, open}) {
    const action = scene.increment ?? scene.decrement
    const [step, setStep] = useState(action.input.properties.step.default)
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

    return <section>
        <div className="counter-readout">{scene.counter}</div>
        <form onSubmit={event => {
            event.preventDefault()
            const input = step === '' ? {} : {step: Number(step)}
            void run(() => action(input))
        }}>
            <label>Step <input type="number" step="any" value={step}
                onChange={event => setStep(event.target.value)} /></label>
            <button disabled={pending}>
                {scene.increment ? 'Increment' : 'Decrement'}
            </button>
        </form>
        <button disabled={pending} onClick={() => run(scene.reset)}>Reset</button>
        <p><button onClick={() => open(scene.homeScene)}>Home</button></p>
        {error && <p>{error}</p>}
    </section>
}

function Scene({scene, open}) {
    if ('counter' in scene) return <Counter scene={scene} open={open} />
    return <>
        <p>{scene.greeting}</p>
        <button onClick={() => open(scene.counterOneScene)}>Count up</button>
        {' '}
        <button onClick={() => open(scene.counterTwoScene)}>Count down</button>
    </>
}

function App() {
    const {scene, open, error} = useObjectScene(
        objects, start, {refreshInterval: 1000},
    )
    return <>
        <link rel="stylesheet" href="/site/site.css" precedence="base" />
        <link rel="stylesheet" href="/site/counter-custom.css"
            precedence="presenter" />
        <main>
            {error && <p>{error}</p>}
            {scene && <Scene scene={scene} open={open} />}
            {!scene && !error && <p>Opening scene…</p>}
        </main>
    </>
}

createRoot(document.getElementById('root')).render(<App />)
