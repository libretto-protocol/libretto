// The counter's scenes over HTTP, on http://127.0.0.1:8790. The server, who
// is asking and which routes are served are the app's.
import {createServer} from 'node:http'
import {toHTTP} from '@viliai/libretto'
import {decrementScene, incrementScene, unauthorizedScene} from './app.js'

const
    endpoints =
        toHTTP([unauthorizedScene, incrementScene, decrementScene]),

    server =
        createServer(async (req, res) => {
            const
                userName = req.headers.authorization ?? 'stranger',
                context = {userName},
                endpoint = endpoints[req.method + ' ' + req.url]

            if (userName === 'Jar Jar') {
                const [, headers, body] =
                    await endpoints['GET /unauthorized'](context)
                return res.writeHead(401, headers).end(body)
            }

            if (!endpoint)
                return res.writeHead(404).end()

            const body =
                (await Array.fromAsync(req.setEncoding('utf8'))).join('')

            send(res, await endpoint(context, {body, headers: req.headers}))
        }),

    send = (res, [status, headers, body]) =>
        res.writeHead(status, headers).end(body)

server.listen(8790, '127.0.0.1')
