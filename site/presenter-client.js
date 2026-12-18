import {libretto} from '@viliai/libretto'
import {mount, webPresenter} from '@viliai/libretto/web'

const host = window.__librettoShowcase ?? (() => { try { return window.parent?.__librettoShowcase } catch { return undefined } })()
const requested = new URLSearchParams(location.search).get('app')
const name = requested === 'order' || requested === 'mail' ? requested : 'counter'

export const app = host
    ? await host.connect(name, 'presenter')
    : await libretto(new URL('messages', import.meta.url).href, {
        headers: {'showcase-door': 'presenter'},
    })

await mount(document.querySelector('main'), app, {}, {presenter: webPresenter})
