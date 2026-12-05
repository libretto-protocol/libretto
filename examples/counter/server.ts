// The counter app over HTTP messages. Run with node server.ts.
import {http, libretto, messages} from '@viliai/libretto'
import scenes from './app.ts'
import types from './app.types.json' with {type: 'json'}

export const app = await libretto(scenes, {types})

if (import.meta.main) {
    const
        port = Number(process.env.PORT ?? 8791),
        server = await app.serve(messages(), http({
            path: '/messages', port, context: () => ({userName: 'Reader'}),
        }))

    console.log('Counter messages on ' + server.url)
}
