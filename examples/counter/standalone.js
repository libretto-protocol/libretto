// The counter over HTTP with the library's own server, on
// http://127.0.0.1:8791, or the port PORT says. SWAGGER=1 serves Swagger UI
// beside it. Who is asking is still the app's to say.
import {http, libretto, resources} from '@viliai/libretto'
import scenes from './app.js'

const
    app = await libretto(scenes),

    {url, swagger} = await app.serve(
        resources({swagger: process.env.SWAGGER === '1'}),
        http({
            port: Number(process.env.PORT ?? 8791),
            context: ({headers}) =>
                ({userName: headers.authorization ?? 'stranger'}),
        }),
    )

console.log('The counter is on ' + url)
if (swagger)
    console.log('Swagger UI is on ' + swagger)
