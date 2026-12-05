// The counter's scenes over HTTP, mounted at http://127.0.0.1:8790/libretto.
// The server, who is asking and what is served beside the app are its own.
import {createServer} from 'node:http'
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

const
    handle = libretto(scenes).toHTTPHandler({base: '/libretto'}),

    server =
        createServer(async (req, res) => {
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

server.listen(8790, '127.0.0.1')
