// Mail in three columns: folders, threads, and the open conversation.
import {useState} from 'react'
import {useObjectScene} from '@viliai/libretto/react'
import './presenter.css'

const
    act = async (action, setError, moved) => {
        setError('')
        try {
            const answer = await action()
            if (!answer.taken) setError(answer.sentence)
            else if (answer.moved) moved(answer.moved)
            return answer.taken
        } catch (error) {
            setError(error.message)
            return false
        }
    },

    List = ({sidebar, label, go}) => <nav aria-label={label}>
        {sidebar.value.map(row =>
            <button key={row.id} onClick={() => go(row.open)}
                aria-current={row.id === sidebar.current || undefined}>
                {row.open.title}
            </button>,
        )}
    </nav>,

    Field = ({name, schema, value, set}) => {
        const change = event => set({[name]: event.target.value})
        return <label>{schema.title ?? name}
            {schema.enum
                ? <select value={value} onChange={change}>
                    {schema.enum.map(one => <option key={one}>{one}</option>)}
                </select>
                : name === 'text'
                ? <textarea rows="6" value={value} onChange={change} />
                : <input value={value} onChange={change} />}
        </label>
    },

    Conversation = ({conversation, moved}) => {
        const
            fields = conversation.say.input.properties,
            blank = () => Object.fromEntries(Object.entries(fields)
                .map(([name, schema]) => [name, schema.default ?? ''])),
            [values, setValues] = useState(blank),
            [error, setError] = useState('')

        return <article className="mail-conversation">
            <h2>{conversation.title}</h2>
            {conversation.messages.map(message =>
                <section key={message.id} data-own={message.own || undefined}>
                    <strong>{message.speaker}</strong>
                    <p>{message.text}</p>
                </section>,
            )}
            <form onSubmit={async event => {
                event.preventDefault()
                if (await act(() => conversation.say(values), setError, moved))
                    setValues(blank())
            }}>
                {Object.entries(fields).map(([name, schema]) =>
                    <Field key={name} name={name} schema={schema}
                        value={values[name]}
                        set={value => setValues({...values, ...value})} />,
                )}
                <button>{conversation.say.title}</button>
                {conversation.archive && <button type="button"
                    disabled={!!conversation.archive.off}
                    onClick={() => act(conversation.archive, setError, moved)}>
                    {conversation.archive.title}
                </button>}
            </form>
            {(error || conversation.error) &&
                <p role="alert">{error || conversation.error}</p>}
        </article>
    }

export default function Presenter({app}) {
    const
        {scene, error, open} =
            useObjectScene(app, () => app.home({}), {refreshInterval: 1000}),
        moved = address => open(() => app.$open(address, {}))

    if (error) return <p>{error}</p>
    if (!scene) return <p>Opening mail…</p>
    const [conversation] = scene.reading
    return <div className="mail">
        <List sidebar={scene.navigation} label="Folders" go={open} />
        <List sidebar={scene.threads} label="Threads" go={open} />
        {conversation
            ? <Conversation key={conversation.id}
                conversation={conversation} moved={moved} />
            : <p className="muted">Nothing here.</p>}
    </div>
}
