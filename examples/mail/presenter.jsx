// Mail in three columns: folders, threads, and the open conversation.
import {useState} from 'react'
import {useObjectScene} from '@viliai/libretto/react'
import './presenter.css'

const
    act = async (action, setError) => {
        setError('')
        try {
            const answer = await action()
            if (!answer.taken) setError(answer.sentence)
            return answer.taken
        } catch (error) {
            setError(error.message)
            return false
        }
    },

    List = ({sidebar, label}) => <nav aria-label={label}>
        {sidebar.value.map(row =>
            <button key={row.id} onClick={() => row.open()}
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
                : name === 'line'
                ? <textarea rows="6" value={value} onChange={change} />
                : <input value={value} onChange={change} />}
        </label>
    },

    Conversation = ({talk}) => {
        const
            fields = talk.say.input.properties,
            blank = () => Object.fromEntries(Object.entries(fields)
                .map(([name, schema]) => [name, schema.default ?? ''])),
            [values, setValues] = useState(blank),
            [error, setError] = useState('')

        return <article className="mail-talk">
            <h2>{talk.title}</h2>
            {talk.lines.map(line =>
                <section key={line.id} data-own={line.own || undefined}>
                    <strong>{line.speaker}</strong>
                    <p>{line.text}</p>
                </section>,
            )}
            <form onSubmit={async event => {
                event.preventDefault()
                if (await act(() => talk.say(values), setError))
                    setValues(blank())
            }}>
                {Object.entries(fields).map(([name, schema]) =>
                    <Field key={name} name={name} schema={schema}
                        value={values[name]}
                        set={value => setValues({...values, ...value})} />,
                )}
                <button>{talk.say.title}</button>
                {talk.archive && <button type="button"
                    disabled={!!talk.archive.off}
                    onClick={() => act(talk.archive, setError)}>
                    {talk.archive.title}
                </button>}
            </form>
            {(error || talk.error) && <p role="alert">{error || talk.error}</p>}
        </article>
    }

export default function Presenter({app}) {
    const {scene, error} =
        useObjectScene(app, () => app.home({}), {refreshInterval: 1000})

    if (error) return <p>{error}</p>
    if (!scene) return <p>Opening mail…</p>
    const [talk] = scene.reading
    return <div className="mail">
        <List sidebar={scene.navigation} label="Folders" />
        <List sidebar={scene.threads} label="Threads" />
        {talk
            ? <Conversation key={talk.id} talk={talk} />
            : <p className="muted">Nothing here.</p>}
    </div>
}
