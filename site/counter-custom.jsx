import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {http, libretto, messages} from '@viliai/libretto'
import {useScene} from '@viliai/libretto/react'
import {SceneView, useAddress} from './react-preview.jsx'

export const app = await libretto(messages(), http('/showcase/counter/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))
const context = {}

function Counter({tree, act, pending}) {
    const action = tree.increment ? 'increment' : 'decrement'
    const [step, setStep] = useState(
        String(tree[action].input.properties.step.default),
    )
    return <section>
        <div className="counter-readout" aria-label="Counter">{tree.counter}</div>
        <form onSubmit={event => {
            event.preventDefault()
            void act([action], step === '' ? {} : {step: Number(step)})
        }}>
            <label>Step <input type="number" step="any" value={step}
                onChange={event => setStep(event.target.value)} /></label>
            <button disabled={pending}>
                {action === 'increment' ? 'Increment' : 'Decrement'}
            </button>
        </form>
        <button disabled={pending} onClick={() => act(['reset'])}>Reset</button>
        <p><a href={'#' + tree.homeScene.to}>Home Scene</a></p>
    </section>
}

function App() {
    const address = useAddress()
    const scene = useScene(app, context, address)
    return <SceneView key={address} scene={scene}>
        {(tree, act, pending) => 'counter' in tree
            ? <Counter tree={tree} act={act} pending={pending} />
            : <>
                <p>{tree.greeting}</p>
                <nav>
                    <a href={'#' + tree.counterOneScene.to}>Counter One Scene</a>
                    {' · '}
                    <a href={'#' + tree.counterTwoScene.to}>Counter Two Scene</a>
                </nav>
            </>}
    </SceneView>
}

createRoot(document.querySelector('main')).render(<App />)
