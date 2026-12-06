// The default browser presenter and server-rendered HTML share one mailbox.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {html, http, libretto, messages} from '@viliai/libretto'
import scenes from './app.js'

const
    app = await libretto(scenes),
    api = app.handler(messages(), http({path: '/messages'})),
    pages = app.handler(html(), http({path: '/html'})),
    bundle = await build({
        stdin: {contents: `
            import {libretto} from './src/index.ts'
            import {mount} from './web/index.ts'
            const app = await libretto(location.origin + '/messages')
            await mount(document.querySelector('main'), app, {})
        `, resolveDir: new URL('../../', import.meta.url).pathname},
        bundle: true, format: 'esm', write: false,
    }),
    css = await readFile(new URL('../../web/libretto.css', import.meta.url)),
    assets = new Map([
        ['/', ['text/html; charset=utf-8', `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Mail</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/mail.css"><main></main>
<script type="module" src="/mail.js"></script></html>`]],
        ['/mail.js', ['text/javascript', bundle.outputFiles[0].contents]],
        ['/mail.css', ['text/css', css]],
    ]),
    serve = async (req, res) => {
        const asset = req.method === 'GET' && assets.get(req.url)
        if (asset) {
            res.writeHead(200, {'content-type': asset[0]})
            return res.end(asset[1])
        }
        const request = {
            method: req.method, path: req.url, headers: req.headers,
            body: (await Array.fromAsync(req.setEncoding('utf8'))).join(''),
        }
        const [status, headers, body] = await pages({}, request)
            ?? await api({}, request) ?? [404, {}, 'Page not found.']
        res.writeHead(status, headers).end(body)
    },
    server = createServer((req, res) => serve(req, res).catch(error => {
        console.error(error)
        res.writeHead(500).end('The server failed.')
    })),
    port = Number(process.env.PORT ?? 8791)

server.listen(port, '127.0.0.1', () =>
    console.log('Mail is on http://127.0.0.1:' + server.address().port +
        '/ (browser) and /html/ (HTML).'))
