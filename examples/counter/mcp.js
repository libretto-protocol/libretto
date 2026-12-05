// The counter for a model's host, over the Model Context Protocol, on this
// process's input and output, as Ada. A host starts it as a program:
//
//     claude mcp add counter -- node examples/counter/mcp.js
import {libretto, mcp, stdio} from '@viliai/libretto'
import scenes from './app.js'

const app = await libretto(scenes)

await app.serve(
    mcp({name: 'counter', version: '1'}),
    stdio({context: {userName: 'Ada'}}),
)
