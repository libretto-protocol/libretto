// The counter from Node, with no transport: first its protocol, then the
// same protocol as objects.
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

const
    app = libretto(scenes),
    context = {userName: 'Ada'},

    {version, tree} =
        await app.read(context, {address: '/increment'})

console.log(tree.counter)                                  // 0

console.log(await app.act(context, {
    address: '/increment',
    path: ['increment'],
    input: {step: 2},
    at: version,
}))                                           // {taken: true, version}

const up = await app.toObjects().increment(context)

console.log(up.counter)                                    // 2
console.log(await up.increment({step: 3}))    // {taken: true, version}
console.log(up.counter)                                    // 5

const down = await up.decrementScene()

console.log(down.greeting, down.counter)          // Welcome Ada 100
console.log(await down.decrement.check({step: 0}))   // {ok: false, ...}
