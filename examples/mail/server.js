// Mail over HTTP messages.
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

const
    port = Number(process.env.PORT ?? 8793),
    app = await libretto(scenes),
    server = await app.serve(`http://127.0.0.1:${port}/messages`, {context: {}})

console.log('Mail messages on ' + server.url)
