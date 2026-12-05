import {http, libretto, messages} from '@viliai/libretto'
import {h, mount} from '@viliai/libretto/web'

export const app = await libretto(messages(), http('/showcase/order/messages', {
    headers: () => ({'showcase-door': 'custom-presenter'}),
}))

document.head.append(h('link', {
    rel: 'stylesheet', href: '/site/order-custom.css',
}))

function productButton(add, product, index, at) {
    const form = at.draw(add, 'add', 'add')
    form.dataset.key = product
    const fields = form.querySelector('fieldset')
    fields.replaceChildren(
        h('input', {type: 'hidden', name: 'name', value: product}),
        h('button', {type: 'submit'}, '+ ' + product))
    if (index > 0) form.replaceChildren(fields)
    return form
}

function receipt(tree, at) {
    if (at.path.length || !tree.order || !tree.add) return at.base()
    const {order, items, add} = tree
    const products = add.input.properties.name.enum
    const next = order.status === 'open' ? 'pay' : 'ship'
    const action = at.draw(tree[next], next, next)
    if (next === 'pay') action.querySelector('button').classList.add('danger')
    return h('article', {class: 'receipt'},
        h('nav', {'aria-label': 'Order navigation'},
            at.draw(tree.customer, 'customer', 'customer'),
            at.draw(tree.orders, 'orders', 'orders')),
        h('div', {class: 'receipt-head'},
            h('span', {class: 'receipt-number'}, 'Order ' + order.number),
            h('span', {class: 'pill ' + order.status}, order.status)),
        h('ul', {class: 'receipt-items'}, ...items.map(item =>
            h('li', {'data-key': item.id},
                h('span', {}, item.quantity + ' ×'),
                h('span', {}, item.name),
                at.draw(item.remove, ['items', item.id, 'remove'], 'remove')))),
        items.length ? undefined
            : h('p', {class: 'muted'}, 'Nothing in the order yet.'),
        h('div', {class: 'receipt-total'},
            h('span', {}, 'Total'), h('strong', {}, order.total)),
        h('div', {class: 'receipt-add'},
            ...products.map((product, index) =>
                productButton(add, product, index, at))),
        h('div', {class: 'receipt-next'}, action),
        h('div', {class: 'receipt-desk'}, at.draw(tree.desk, 'desk', 'desk')))
}

await mount(document.querySelector('main'), app, {}, {
    renderers: {group: receipt},
})
