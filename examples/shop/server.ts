// The order app over HTTP messages. Run with node server.ts.
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

export const app = await libretto(scenes)

if (import.meta.main) {
    const
        port = Number(process.env.PORT ?? 8792),
        server = await app.serve(`http://127.0.0.1:${port}/messages`, {
            context: {seat: 'reader'},
        })

    console.log('Order messages on ' + server.url)
}
