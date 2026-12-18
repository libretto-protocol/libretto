// libretto 8080 engage objects
import {libretto} from '@viliai/libretto'

const app = (await libretto(8080)).toObjects()

console.log(await app.home({}))
