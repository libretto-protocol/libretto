import {libretto} from '@viliai/libretto'
import scenes from './app.ts'

const
    app = await libretto(scenes),
    server = await app.serve('http://127.0.0.1:8791/messages', {
        context: {userName: 'Reader'},
    })

console.log('Counter messages on ' + server.url)
