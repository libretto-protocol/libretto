// One shared mailbox. Restarting the app restores its three conversations.
import {action, link, scene, sidebar, conversation} from '@viliai/libretto'

const
    me = 'desk@example.org',
    folders = {inbox: 'Inbox', drafts: 'Drafts', archive: 'Archive',
        sent: 'Sent'},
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
    threads = folder => {
        const found = new Map()
        for (const mail of messages) {
            const included = folder === 'sent' ? mail.sender === me
                : folder === 'archive' ? archived.has(mail.thread)
                : mail.recipient === me && !archived.has(mail.thread)
            if (included) found.set(mail.thread, mail.subject)
        }
        return found
    },
    entries = folder => folder === 'drafts'
        ? [...drafts].map(([id, draft]) => [id, draft.subject || 'Untitled'])
        : [...threads(folder)],
    at = (folder, thread) => ({
        ...(folder === 'inbox' ? {} : {folder}),
        ...(thread === undefined ? {} : {thread}),
    }),
    string = (title, value) => ({type: 'string', title, default: value}),
    input = (properties, required) => ({
        type: 'object', properties, required, additionalProperties: false,
    }),
    append = (thread, to, subject, line) => {
        messages.push(message(crypto.randomUUID(), thread, me, to, subject,
            line, new Date().toISOString()))
    },
    compose = draft => conversation({
        id: draft.id ?? 'new',
        title: draft.id ? 'Edit draft' : 'New mail',
        multiline: true,
        lines: [],
        say: action(({to = '', subject = '', line, delivery = 'Send'},
            {go}) => {
            const id = draft.id ?? crypto.randomUUID().slice(0, 8)
            if (delivery === 'Save draft' || !to.trim() ||
                !subject.trim() || !line.trim()) {
                drafts.set(id, {id, to, subject, line,
                    ...(delivery === 'Send' ? {notice: 'Draft saved.' +
                        ' Sending needs To, Subject and Body.'} : {})})
                go(home, {folder: 'drafts', thread: id})
                return
            }
            append(id, to, subject, line)
            drafts.delete(id)
            go(home, {folder: 'sent', thread: id})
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

        return conversation({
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
            archive: action((_, {go}) => {
                archived.add(thread)
                go(home)
            }, {title: 'Archive thread',
                off: archived.has(thread) ? 'Already archived.' : undefined}),
        })
    },
    mailbox = (folder, current, reading, composing = false) => ({
        threads: sidebar({
            beside: true, narrow: true,
            ...(current === undefined ? {} : {current}),
            value: entries(folder).map(([id, title]) =>
                ({id, open: link(home, {params: at(folder, id), title})})),
        }),
        navigation: sidebar({
            current: composing ? 'compose' : folder,
            value: [
                ...Object.entries(folders).map(([id, title]) =>
                    ({id, open: link(home, {params: at(id), title})})),
                {id: 'compose', open: link(composer, {title: 'New mail'})},
            ],
        }),
        reading: reading === undefined ? [] : [reading],
    })

export const
    home = scene('home', (_, {folder = 'inbox', thread}) => {
        const
            listed = entries(folder),
            id = thread ?? listed[0]?.[0]

        if (!listed.some(([each]) => each === id))
            return mailbox(folder)
        return mailbox(folder, id, folder === 'drafts'
            ? compose(drafts.get(id)) : conversation(id))
    }, {
        params: {
            folder: {type: 'string', enum: Object.keys(folders)},
            thread: {type: 'string'},
        },
        context: {type: 'object'},
    }),

    composer = scene('compose', () =>
        mailbox('inbox', undefined, compose({to: '', subject: '', line: ''}),
            true), {address: '/compose'})

export default [home, composer]
