// libretto 8080 engage protocol
import {libretto} from '@viliai/libretto'

const app = await libretto(8080)

console.log(await app.read({}, {address: '/'}))
