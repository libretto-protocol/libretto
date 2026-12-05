// The shop in a browser, on http://127.0.0.1:8790, or the port PORT says:
// the page, the library's modules as the browser reads them (their types
// taken off, nothing bundled), and the shop's messages at /messages.
// ?as=clerk says who is asking; the reader where it says none.
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {stripTypeScriptTypes} from 'node:module'
import {http, libretto, messages} from '@viliai/libretto'
import scenes from './app.js'

const
    library = new URL('../../', import.meta.url),
    app = await libretto(scenes),
    said = app.handler(messages(), http({path: '/messages'})),

    // The library's own files, and nothing outside src/ and web/.
    file = async path => {
        if (!/^\/(src|web)\/[a-z-]+\.(ts|css)$/.test(path)) return
        const text =
            await readFile(new URL('.' + path, library), 'utf8').catch(() => {})
        if (text === undefined) return
        return path.endsWith('.css')
            ? ['text/css', text]
            : ['text/javascript', stripTypeScriptTypes(text)]
    },

    server =
        createServer(async (req, res) => {
            if (req.method === 'GET' && req.url.split('?')[0] === '/')
                return res
                    .writeHead(200, {'content-type': 'text/html'})
                    .end(await readFile(new URL('page.html', import.meta.url)))

            const found = req.method === 'GET' && await file(req.url)
            if (found)
                return res
                    .writeHead(200, {'content-type': found[0]})
                    .end(found[1])

            const
                body =
                    (await Array.fromAsync(req.setEncoding('utf8'))).join(''),
                seat = req.headers.authorization === 'clerk'
                    ? 'clerk' : 'reader',
                answer = await said({seat}, {
                    method: req.method,
                    path: req.url,
                    body,
                    headers: req.headers,
                })

            if (!answer)
                return res.writeHead(404).end()

            const [status, headers, text] = answer
            res.writeHead(status, headers).end(text)
        }),

    port = Number(process.env.PORT ?? 8790)

server.listen(port, '127.0.0.1', () =>
    console.log('The shop is on http://127.0.0.1:' + port + '/?as=reader'))
