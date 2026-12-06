import {useEffect, useState, useSyncExternalStore} from 'react'
import {createRoot} from 'react-dom/client'
import {http, libretto, messages} from '@viliai/libretto'
import {useScene} from '@viliai/libretto/react'

const app = await libretto(messages(), http('/showcase/counter/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))
const context = {}
const readAddress = () => location.hash.slice(1) || '/'
const firstAddress = readAddress()

function subscribeToHash(notify) {
    window.addEventListener('hashchange', notify)
    return () => window.removeEventListener('hashchange', notify)
}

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

function SceneView({scene, children}) {
    useEffect(() => {
        if (scene.status === 'moved') location.replace('#' + scene.to)
    }, [scene.status, scene.to])

    if (scene.status === 'error') return <p role="alert">{scene.sentence}</p>
    if (scene.status !== 'ready') return <p role="status">Opening scene…</p>
    return <Actions scene={scene}>{children}</Actions>
}

function Actions({scene, children}) {
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    async function act(path, input) {
        setPending(true)
        setError('')
        try {
            const answer = await scene.act(path, input)
            if (!answer.taken) setError(answer.sentence)
            else if (answer.moved) location.hash = answer.moved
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

function Preview() {
    const address = useSyncExternalStore(subscribeToHash, readAddress)
    const [error, setError] = useState('')

    // The HTTP client refreshes scenes watched by useScene.
    useEffect(() => {
        let active = true
        let timer = setTimeout(refresh, 1000)
        async function refresh() {
            try {
                if (!document.hidden) await app.changed()
                if (active) setError('')
            } catch (error) {
                if (active) setError(error.message)
            } finally {
                if (active) timer = setTimeout(refresh, 1000)
            }
        }
        return () => {
            active = false
            clearTimeout(timer)
        }
    }, [])

    return <>
        <link rel="stylesheet" href="/site/site.css" precedence="base" />
        <link rel="stylesheet" href="/site/counter-custom.css"
            precedence="presenter" />
        <header className="scene-bar">
            <button type="button" aria-label="Back"
                disabled={address === firstAddress}
                onClick={() => history.back()}>←</button>
            <code>{address}</code>
        </header>
        <main aria-label="Scene"><App address={address} /></main>
        {error && <p role="alert">{error}</p>}
    </>
}

createRoot(document.getElementById('root')).render(<Preview />)
