// The counter from another process, as messages over HTTP: start server.js
// first, on http://127.0.0.1:8790, or the port PORT says. Each call is made
// as a context, which travels as a header.
import {http, libretto, messages} from '@viliai/libretto'

const
    at = 'http://127.0.0.1:' + (process.env.PORT ?? 8790) + '/messages',
    app = await libretto(messages(), http(at, {
        headers: ({userName}) => ({authorization: userName}),
    })),

    home = await app.toObjects().home({userName: 'Ada'}),
    up = await home.incrementScene()

console.log(home.greeting)                                 // Welcome Ada
console.log(await up.increment({step: 2}))    // {taken: true, version}
console.log(up.counter)                    // 2 more than it was

await app.close()
