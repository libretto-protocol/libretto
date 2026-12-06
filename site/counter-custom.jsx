import {useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {HashRouter, Link, Navigate, useLocation, useNavigate} from 'react-router'
import {http, libretto, messages} from '@viliai/libretto'
import {useScene} from '@viliai/libretto/react'

const app = await libretto(messages(), http('/showcase/counter/messages', {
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
        <p><Link to={tree.homeScene.to}>Home Scene</Link></p>
    </section>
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
            {(tree, act, pending) => 'counter' in tree
                ? <Counter tree={tree} act={act} pending={pending} />
                : <>
                    <p>{tree.greeting}</p>
                    <nav>
                        <Link to={tree.counterOneScene.to}>Counter One Scene</Link>
                        {' · '}
                        <Link to={tree.counterTwoScene.to}>Counter Two Scene</Link>
                    </nav>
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
        <link rel="stylesheet" href="/site/counter-custom.css"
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
