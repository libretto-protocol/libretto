export const librettoImport = "import {libretto} from '@viliai/libretto'";

export const connection = (objects = false) => `${librettoImport}

const app = ${objects ? '(await libretto(8080)).toObjects()' : 'await libretto(8080)'}`;

export function requestSource(path: string, message?: object): string {
  const url = 'http://127.0.0.1:8080' + (path === '/' ? '' : path);
  const fetch = message === undefined ? `fetch('${url}')` : `fetch('${url}', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(${JSON.stringify(message, null, 4).replace(/\n/g, '\n    ')}),
})`;
  return `console.log(await (await ${fetch}).json())`;
}

export const serverSource = (file: string) => `import {createServer} from 'node:http'
import {html, http, libretto, mcp, messages, rest} from '@viliai/libretto'
import scenes from './${file}'

const
    port = Number(process.env.PORT ?? 8080),
    app = await libretto(scenes),
    handlers = [
        app.handler(html(), http({path: '/html'})),
        app.handler(rest({swagger: true}), http({path: '/rest'})),
        app.handler(mcp({name: 'libretto', version: '0'}), http({path: '/mcp'})),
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
                if (answer) return res.writeHead(answer[0], answer[1]).end(answer[2])
            }
            res.writeHead(404).end()
        } catch (error) {
            console.error(error)
            res.writeHead(500).end()
        }
    })

server.listen(port, '127.0.0.1', () => console.log('Listening on port ' + port))
`;
