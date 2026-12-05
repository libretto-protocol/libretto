// A server that has endpoints of its own, with the counter's scenes added
// beside them under /libretto, on http://127.0.0.1:8790, or the port PORT
// says. The server, who is asking and everything outside /libretto are its
// own.
import {createServer} from 'node:http'
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

const
    handle = libretto(scenes).toHTTPHandler({base: '/libretto'}),

    server =
        createServer(async (req, res) => {
            // The server's own endpoints, as they were before Libretto.
            if (req.method === 'GET' && req.url === '/health')
                return res.writeHead(200).end('ok')

            const
                userName = req.headers.authorization ?? 'stranger',
                context = {userName},
                body =
                    (await Array.fromAsync(req.setEncoding('utf8'))).join('')

            if (userName === 'Jar Jar') {
                const [, headers, said] = await handle(
                    context,
                    {method: 'GET', path: '/libretto/unauthorized'},
                )
                return res.writeHead(401, headers).end(said)
            }

            // Libretto answers what is under /libretto, and nothing else.
            const answer = await handle(context, {
                method: req.method,
                path: req.url,
                body,
                headers: req.headers,
            })

            if (!answer)
                return res.writeHead(404).end()

            const [status, headers, said] = answer
            res.writeHead(status, headers).end(said)
        })

const port = Number(process.env.PORT ?? 8790)

server.listen(port, '127.0.0.1', () => console.log(
    'The server is on http://127.0.0.1:' + port
        + ', the counter under /libretto',
))
