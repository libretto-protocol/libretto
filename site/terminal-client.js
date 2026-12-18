import {libretto} from '@viliai/libretto'
import {cliPresenter, mountTerminal, tuiPresenter} from '@viliai/libretto/web'

const host = window.__librettoShowcase ?? (() => { try { return window.parent?.__librettoShowcase } catch { return undefined } })()
const selection = new URLSearchParams(location.search)
const mode = selection.get('mode')
const name = selection.get('app')
const url = location.origin + '/showcase/' + name + '/messages'
const app = host
    ? await host.connect(name, mode)
    : await libretto(url, {headers: {'showcase-door': mode}})

const terminal = await mountTerminal(document.querySelector('main'), app, {}, {
    mode,
    presenter: mode === 'tui' ? tuiPresenter : cliPresenter,
    address: location.hash.slice(1) || '/',
    refreshInterval: 1000,
})

window.addEventListener('pagehide', () => {
    terminal.close()
    void app.close()
}, {once: true})
