import {useEffect, useState, useSyncExternalStore} from 'react'

const addressNow = () => location.hash.slice(1) || '/'
const followHash = notify => {
    window.addEventListener('hashchange', notify)
    return () => window.removeEventListener('hashchange', notify)
}

export function useAddress() {
    return useSyncExternalStore(followHash, addressNow)
}

export function SceneView({scene, children}) {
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
