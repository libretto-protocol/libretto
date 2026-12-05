import {http, libretto, messages} from '@viliai/libretto'
import scenes from './app.ts'

const
    app = await libretto(scenes),
    server = await app.serve(messages(), http({
        path: '/messages',
        port: 8791,
        context: () => ({userName: 'Reader'}),
    }))

console.log('Counter messages on ' + server.url)
