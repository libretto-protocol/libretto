import {http, libretto, messages} from '@viliai/libretto'
import {mount} from '@viliai/libretto/web'

export const app = await libretto(messages(), http('/showcase/counter/messages', {
    headers: () => ({'showcase-door': 'presenter'}),
}))

await mount(document.querySelector('main'), app, {})
