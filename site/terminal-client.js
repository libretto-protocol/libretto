import {libretto} from '@viliai/libretto'
import {mountTerminal} from '@viliai/libretto/web'

const selection = new URLSearchParams(location.search)
const mode = selection.get('mode')
const url = location.origin + '/showcase/' + selection.get('app') + '/messages'
const app = await libretto(url, {headers: {'showcase-door': mode}})

const terminal = await mountTerminal(document.querySelector('main'), app, {}, {
    mode,
    address: location.hash.slice(1) || '/',
    refreshInterval: 1000,
})

window.addEventListener('pagehide', () => {
    terminal.close()
    void app.close()
}, {once: true})
