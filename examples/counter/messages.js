// The counter as messages, one to a line on this process's input and output,
// as Ada: the program client.js and ssh.js start.
import {libretto, messages, stdio} from '@viliai/libretto'
import scenes from './app.js'

const app = await libretto(scenes)

await app.serve(messages(), stdio({context: {userName: 'Ada'}}))
