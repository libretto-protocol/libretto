import {http, libretto, messages} from '@viliai/libretto'
import {h, mount} from '@viliai/libretto/web'

export const app = await libretto(messages(), http('/showcase/counter/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))

document.head.append(h('link', {
    rel: 'stylesheet', href: '/site/counter-custom.css',
}))

function counter(tree, at) {
    return h('section', {},
        h('div', {class: 'counter-readout', 'aria-label': 'Counter'},
            String(tree.counter)),
        tree.increment
            ? at.draw(tree.increment, 'increment', 'increment')
            : at.draw(tree.decrement, 'decrement', 'decrement'),
        at.draw(tree.reset, 'reset', 'reset'),
        at.draw(tree.homeScene, 'homeScene', 'homeScene'))
}

await mount(document.querySelector('main'), app, {}, {
    scenes: {'/counterOne': counter, '/counterTwo': counter},
})
