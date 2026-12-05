// The typed counter on the library's own server, on http://127.0.0.1:8798, or
// the port PORT says, with Swagger UI at /.libretto/api. Its types come from
// app.types.json, which `libretto types` writes from app.ts:
//
//     node node/cli.ts types examples/counter/app.ts \
//         --out examples/counter/app.types.json
import {http, libretto, resources} from '@viliai/libretto'
import scenes from './app.ts'
import types from './app.types.json' with {type: 'json'}

const
    app = await libretto(scenes, {types}),

    {url, swagger} = await app.serve(
        resources({swagger: true}),
        http({
            port: Number(process.env.PORT ?? 8798),
            context: ({headers}) =>
                ({userName: String(headers?.authorization ?? 'stranger')}),
        }),
    )

console.log('The counter is on ' + url)
console.log('Swagger UI is on ' + swagger)
