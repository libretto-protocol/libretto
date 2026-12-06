// One shared mailbox. Restarting the app restores its three conversations.
import {action, scene, sidebar, talk} from '@viliai/libretto'

const
    me = 'desk@example.org',
    folders = ['Inbox', 'Drafts', 'Archive', 'Sent'],
    message = (id, thread, sender, recipient, subject, body, timestamp) =>
        ({id, thread, sender, recipient, subject, body, timestamp}),
    messages = [
        message('1', 'a', 'ada@example.org', me, 'Print proofs',
            'The proofs are ready.', '2026-10-01T09:00:00Z'),
        message('2', 'a', 'ada@example.org', me, 'Print proofs',
            'Page four has the revised caption.', '2026-10-01T09:05:00Z'),
        message('3', 'b', 'sam@example.org', me, 'Friday delivery',
            'Can we deliver on Friday?', '2026-10-01T10:00:00Z'),
        message('4', 'c', 'lee@example.org', me, 'Studio visit',
            'See you at the studio.', '2026-10-01T11:00:00Z'),
    ],
    archived = new Set(),
    drafts = new Map(),
    view = {folder: 'Inbox', thread: 'a', draft: null},
    threads = folder => {
        const found = new Map()
        for (const mail of messages) {
            const included = folder === 'Sent' ? mail.sender === me
                : folder === 'Archive' ? archived.has(mail.thread)
                : mail.recipient === me && !archived.has(mail.thread)
            if (included) found.set(mail.thread, mail.subject)
        }
        return found
    },
    select = (folder, id) => {
        view.folder = folder
        view.thread = folder === 'Drafts' ? null : id
        view.draft = folder === 'Drafts' ? drafts.get(id) : null
    },
    entries = folder => folder === 'Drafts'
        ? [...drafts].map(([id, draft]) => [id, draft.subject || 'Untitled'])
        : [...threads(folder)],
    openFolder = folder => select(folder, entries(folder)[0]?.[0]),
    fresh = () => {
        view.thread = null
        view.draft = {id: crypto.randomUUID(), to: '', subject: '', line: ''}
    },
    button = (id, title, handle) => ({
        id, open: action(handle, {title}),
    }),
    string = (title, value) => ({type: 'string', title, default: value}),
    input = (properties, required) => ({
        type: 'object', properties, required, additionalProperties: false,
    }),
    append = (thread, to, subject, line) => {
        messages.push(message(crypto.randomUUID(), thread, me, to, subject,
            line, new Date().toISOString()))
    },
    compose = draft => talk({
        id: draft.id,
        title: drafts.has(draft.id) ? 'Edit draft' : 'New mail',
        multiline: true,
        lines: [],
        say: action(({to = '', subject = '', line, delivery = 'Send'}) => {
            if (delivery === 'Save draft' || !to.trim() ||
                !subject.trim() || !line.trim()) {
                const saved = {...draft, to, subject, line}
                drafts.set(draft.id, saved)
                select('Drafts', draft.id)
                if (delivery === 'Send')
                    saved.notice = 'Draft saved. Sending needs To, Subject' +
                        ' and Body.'
                else delete saved.notice
                return
            }
            append(draft.id, to, subject, line)
            drafts.delete(draft.id)
            select('Sent', draft.id)
        }, {
            title: 'Send or save',
            input: input({
                to: string('To', draft.to),
                subject: string('Subject', draft.subject),
                line: string('Body', draft.line),
                delivery: {type: 'string', title: 'Delivery',
                    enum: ['Send', 'Save draft'], default: 'Send'},
            }, ['line']),
        }),
        ...(draft.notice ? {error: draft.notice} : {}),
    }),
    conversation = thread => {
        const
            mail = messages.filter(each => each.thread === thread),
            first = mail[0],
            to = first.sender === me ? first.recipient : first.sender

        return talk({
            id: thread, title: first.subject, multiline: true,
            lines: mail.map(each => ({
                id: each.id, speaker: each.sender, own: each.sender === me,
                text: each.body, status: 'said',
            })),
            say: action(({line}) => append(thread, to, first.subject, line), {
                title: 'Reply',
                input: input({line: {type: 'string', title: 'Body',
                    minLength: 1}}, ['line']),
            }),
            archive: action(() => {
                archived.add(thread)
                openFolder('Inbox')
            }, {title: 'Archive thread',
                off: archived.has(thread) ? 'Already archived.' : undefined}),
        })
    }

export const home = scene('home', () => ({
    threads: sidebar({
        beside: true, narrow: true,
        ...(view.thread ? {current: view.thread}
            : drafts.has(view.draft?.id) ? {current: view.draft.id} : {}),
        value: entries(view.folder).map(([id, title]) =>
            button(id, title, () => select(view.folder, id))),
    }),
    navigation: sidebar({
        current: view.draft && !drafts.has(view.draft.id)
            ? 'compose' : view.folder,
        value: [
            ...folders.map(name =>
                button(name, name, () => openFolder(name))),
            button('compose', 'New mail', fresh),
        ],
    }),
    reading: view.draft ? [compose(view.draft)]
        : view.thread ? [conversation(view.thread)] : [],
}))

export default [home]
