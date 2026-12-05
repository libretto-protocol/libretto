// Open a remote Libretto app in the default web presenter.
import {http, libretto, messages} from '@viliai/libretto'
import {mount} from '@viliai/libretto/web'

export async function openPresenter(element, url) {
    const app = await libretto(messages(), http(url, {
        headers: () => ({'showcase-door': 'presenter'}),
    }))

    await mount(element, app, {})
    return app
}
