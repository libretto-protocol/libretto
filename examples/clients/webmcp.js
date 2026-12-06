// Serve a browser build with a <main> at http://127.0.0.1:5173, in a browser
// that has WebMCP.
import {mount} from '@viliai/libretto/web'
import '@viliai/libretto/web/libretto.css'
import {libretto} from '@viliai/libretto'

await mount(document.querySelector('main'), await libretto(8080), {}, {
    webmcp: true,
})
