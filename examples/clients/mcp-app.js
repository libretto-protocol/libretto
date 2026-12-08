// libretto examples/shop/app.ts engage mcp --page examples/clients/mcp-app.js
import {mountMcpApp, webPresenter} from '@viliai/libretto/web'
import '@viliai/libretto/web/libretto.css'

await mountMcpApp(document.querySelector('main'), {presenter: webPresenter})
