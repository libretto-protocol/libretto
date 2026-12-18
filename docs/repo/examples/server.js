// Serves the app module it is given, for example
// node examples/server.js examples/counter/app.ts
// as HTML, REST, MCP with its MCP App and messages on http://127.0.0.1:8080,
// or the port PORT says. Its types come from its code, as libretto types
// writes them.
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {html, htmlPresenter, http, libretto, mcp, mcpPage, messages, rest}
    from '@viliai/libretto'
import {typesOf} from '@viliai/libretto/generator'

const
    file = resolve(process.argv[2]),
    port = Number(process.env.PORT ?? 8080),
    {default: scenes} = await import(pathToFileURL(file).href),
    app = await libretto(scenes, {types: typesOf(file)}),
    page = await mcpPage('examples/clients/mcp-app.js'),
    handlers = [
        app.handler(html({presenter: htmlPresenter}), http({path: '/html'})),
        app.handler(rest({swagger: true}), http({path: '/rest'})),
        app.handler(mcp({name: 'libretto', version: '0', page}),
            http({path: '/mcp'})),
        app.handler(messages(), http()),
    ],
    context = {userName: 'Reader'},
    origin = 'http://127.0.0.1:5173',
    server = createServer(async (req, res) => {
        try {
            if (req.headers.origin === origin) {
                res.setHeader('Access-Control-Allow-Origin', origin)
                res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
                if (req.method === 'OPTIONS') return res.writeHead(204).end()
            }
            const request = {
                method: req.method,
                path: req.url,
                headers: req.headers,
                body: (await Array.fromAsync(req.setEncoding('utf8'))).join(''),
            }
            for (const handle of handlers) {
                const answer = await handle(context, request)
                if (answer)
                    return res.writeHead(answer[0], answer[1]).end(answer[2])
            }
            res.writeHead(404).end()
        } catch (error) {
            console.error(error)
            res.writeHead(500).end()
        }
    })

server.listen(port, '127.0.0.1', () =>
    console.log('Listening on http://127.0.0.1:' + port))
