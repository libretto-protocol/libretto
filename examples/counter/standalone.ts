// The typed counter on the library's own server, mounted at
// http://127.0.0.1:8798/libretto, with Swagger UI at
// /libretto/.libretto/api. Its types come from app.types.json,
// which `libretto types` writes from app.ts:
//
//     node node/cli.ts types examples/counter/app.ts \
//         --out examples/counter/app.types.json
import {libretto} from '@viliai/libretto'
import scenes from './app.ts'
import types from './app.types.json' with {type: 'json'}

await libretto(scenes, {types}).toHTTPServer({
    context: req => ({userName: req.headers.authorization ?? 'stranger'}),
    port: 8798,
    base: '/libretto',
    swagger: true,
})
