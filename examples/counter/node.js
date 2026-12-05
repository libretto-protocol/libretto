// The counter's scenes from Node, with no transport: first as plain calls,
// then as live objects over the same calls.
import {toCalls, toLive} from '@viliai/libretto'
import {decrementScene, incrementScene} from './app.js'

const
    calls = toCalls([incrementScene, decrementScene]),
    live = toLive([incrementScene, decrementScene]),
    context = {userName: 'Ada'},

    {version, tree} =
        await calls.read(context, {address: '/increment'})

console.log(tree.counter)                                  // 0

console.log(await calls.act(context, {
    address: '/increment',
    path: ['increment'],
    input: {step: 2},
    at: version,
}))                                           // {taken: true, version}

const up = await live.increment(context)

console.log(up.counter)                                    // 2
console.log(await up.increment({step: 3}))    // {taken: true, version}

const down = await up.decrementScene()

console.log(down.greeting, down.counter)          // Welcome Ada 100
console.log(await down.decrement({step: 0}))  // {taken: false, ...}
