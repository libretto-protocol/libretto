import {http, libretto, messages} from '@viliai/libretto'
import scenes from './app.ts'
import types from './app.types.json' with {type: 'json'}

const
    app = await libretto(scenes, {types}),
    server = await app.serve(messages(), http({
        path: '/messages',
        port: 8791,
        context: () => ({userName: 'Reader'}),
    }))

console.log('Counter messages on ' + server.url)
