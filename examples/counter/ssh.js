// The counter on another machine, over SSH: its encryption, its login with
// the keys one has, and no port to open, for no code of Libretto's. HOST
// names the machine, which has the library and the counter where this one
// has them.
import {libretto, messages, stdio} from '@viliai/libretto'

const
    host = process.env.HOST ?? 'localhost',
    server = ['ssh', host, 'node', import.meta.dirname + '/messages.js'],
    app = await libretto(messages(), stdio(server)),

    up = await app.toObjects().increment()

console.log('The counter on ' + host + ' is at ' + up.counter)
await up.increment({step: 1})
console.log('and now at ' + up.counter)

await app.close()
