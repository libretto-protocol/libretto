// A server that has endpoints of its own, with the counter's scenes added
// beside them under /libretto, and in its own OpenAPI document and Swagger UI,
// on http://127.0.0.1:8790, or the port PORT says. The server, who is asking
// and everything outside /libretto are its own.
import {createServer} from 'node:http'
import {libretto, swaggerUI} from '@viliai/libretto'
import scenes from './app.js'

const
    app = libretto(scenes),
    handle = app.toHTTPHandler({swagger: true, base: '/libretto'}),

    // The server's own OpenAPI document, the counter's paths put beside its
    // own, each under the handler's base.
    openapi = async () => ({
        openapi: '3.1.0',
        info: {title: 'A server with a counter', version: '1'},
        paths: {
            '/health': {get: {responses: {200: {description: 'ok'}}}},
            ...(await handle.document()).paths,
        },
    }),

    server =
        createServer(async (req, res) => {
            // The server's own endpoints, as they were before Libretto.
            if (req.method === 'GET' && req.url === '/health')
                return res.writeHead(200).end('ok')

            if (req.method === 'GET' && req.url === '/openapi.json')
                return res
                    .writeHead(200, {'content-type': 'application/json'})
                    .end(JSON.stringify(await openapi()))

            // Swagger UI for the server's own document, the counter in it.
            if (req.method === 'GET' && req.url === '/docs')
                return res
                    .writeHead(200, {'content-type': 'text/html'})
                    .end(swaggerUI('/openapi.json'))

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

server.listen(port, '127.0.0.1', () => {
    const at = 'http://127.0.0.1:' + port
    console.log('The server is on ' + at + ', the counter under /libretto')
    console.log('Its OpenAPI document is on ' + at + '/openapi.json')
    console.log('Swagger UI for all of it is on ' + at + '/docs')
    if (handle.swagger)
        console.log('Swagger UI for the counter alone is on '
            + at + handle.swagger)
})
