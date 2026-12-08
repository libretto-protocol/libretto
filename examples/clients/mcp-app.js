// Bundle into one HTML document and give it to mcp({page}). A host that
// draws MCP Apps, such as MCP Inspector, shows it when a model calls show.
import {mountMcpApp, webPresenter} from '@viliai/libretto/web'
import '@viliai/libretto/web/libretto.css'

await mountMcpApp(document.querySelector('main'), {presenter: webPresenter})
