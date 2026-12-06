import {libretto} from '@viliai/libretto'
import {mount} from '@viliai/libretto/web'

export const app = await libretto(new URL('messages', import.meta.url).href, {
    headers: {'showcase-door': 'presenter'},
})

await mount(document.querySelector('main'), app, {})
