// The counter from another process: client.js starts messages.js and speaks
// to it over its input and output. Its objects are live: what the server
// sends when a scene changes shows in them unasked.
import {libretto, messages, stdio} from '@viliai/libretto'

const
    server = ['node', import.meta.dirname + '/messages.js'],
    app = await libretto(messages(), stdio(server)),

    home = await app.toObjects().home(),
    up = await home.incrementScene()

console.log(home.greeting)                                 // Welcome Ada
console.log(up.counter)                                    // 0
console.log(await up.increment({step: 2}))    // {taken: true, version}
console.log(up.counter)                                    // 2

await app.act(undefined, {address: '/increment', path: ['reset']})
console.log(up.counter)                      // 0, as the server said

await app.close()
