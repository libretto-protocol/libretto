// The counter from Node, with no transport: first its protocol, then the
// same protocol as objects.
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

const
    app = await libretto(scenes),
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

const home = await app.toObjects().home(context)

console.log(home.greeting)                             // Welcome Ada

const up = await home.incrementScene()

console.log(up.counter)                                    // 2
console.log(await up.increment({step: 3}))    // {taken: true, version}
console.log(up.counter)                                    // 5
console.log(await up.reset(), up.counter)       // {taken: true, ...} 0
console.log(await up.increment.check({step: 0}))     // {ok: false, ...}
