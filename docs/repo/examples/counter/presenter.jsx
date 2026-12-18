// The counter drawn its own way: the count large, and its step beside it.
import {useState} from 'react'
import {useObjectScene} from '@viliai/libretto/react'
import './presenter.css'

const
    act = async (action, setError) => {
        setError('')
        try {
            const answer = await action()
            if (!answer.taken) setError(answer.sentence)
        } catch (error) {
            setError(error.message)
        }
    },

    Counter = ({scene, open}) => {
        const
            change = scene.increment ?? scene.decrement,
            [step, setStep] = useState(change.input.properties.step.default),
            [error, setError] = useState('')

        return <section>
            <div className="counter-readout">{scene.counter}</div>
            <form onSubmit={event => {
                event.preventDefault()
                act(() => change(step === '' ? {} : {step: Number(step)}),
                    setError)
            }}>
                <label>Step <input type="number" value={step}
                    onChange={event => setStep(event.target.value)} /></label>
                <button>{scene.increment ? 'Increment' : 'Decrement'}</button>
            </form>
            <button onClick={() => act(scene.reset, setError)}>Reset</button>
            <p><button onClick={() => open(scene.homeScene)}>Home</button></p>
            {error && <p>{error}</p>}
        </section>
    },

    Home = ({scene, open}) => <>
        <p>{scene.greeting}</p>
        <button onClick={() => open(scene.counterOneScene)}>Count up</button>
        {' '}
        <button onClick={() => open(scene.counterTwoScene)}>Count down</button>
    </>

export default function Presenter({app}) {
    const {scene, open, error} =
        useObjectScene(app, () => app.home({}), {refreshInterval: 1000})

    if (error) return <p>{error}</p>
    if (!scene) return <p>Opening the counter…</p>
    return 'counter' in scene
        ? <Counter scene={scene} open={open} />
        : <Home scene={scene} open={open} />
}
