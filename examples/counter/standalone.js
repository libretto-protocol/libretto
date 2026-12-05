// The counter over HTTP with the library's own server, on
// http://127.0.0.1:8791, or the port PORT says. Who is asking is still the
// app's to say.
import {libretto} from '@viliai/libretto'
import scenes from './app.js'

await libretto(scenes).toHTTPServer({
    context: req => ({userName: req.headers.authorization ?? 'stranger'}),
    port: Number(process.env.PORT ?? 8791),
})
