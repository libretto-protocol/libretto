// A small shop: its orders, their customers and items, and a desk whose
// replies are written word by word. The reader may pay and the clerk may
// ship. The context says who is asking, {"seat": "clerk"} for the clerk.
import {action, busy, group, link, sidebar, refused, scene, conversation}
    from '@viliai/libretto'

const
    PRICES = {'Tea, 250 g': 950, Teapot: 1900, Strainer: 450},

    ADD = {
        type: 'object',
        properties: {
            name: {type: 'string', title: 'Product', enum: Object.keys(PRICES)},
            quantity: {type: 'integer', title: 'Quantity', minimum: 1},
        },
        required: ['name'],
    },

    SAY = {
        type: 'object',
        properties: {text: {type: 'string', minLength: 1, maxLength: 200}},
        required: ['text'],
    },

    money = cents => (cents / 100).toFixed(2) + ' EUR',

    NUMBER = {type: 'integer', minimum: 1},

    customers = new Map([[7, 'A. Reader'], [8, 'B. Reader']]),

    orders = new Map([
        [42, {
            number: 42,
            customer: 7,
            status: 'open',
            items: [
                {id: 'a1', name: 'Tea, 250 g', quantity: 2},
                {id: 'b7', name: 'Teapot', quantity: 1},
            ],
            messages: [],
            replying: false,
            next: 1,
        }],
        [43, {
            number: 43,
            customer: 8,
            status: 'paid',
            items: [{id: 'a1', name: 'Strainer', quantity: 1}],
            messages: [],
            replying: false,
            next: 1,
        }],
    ]),

    orderRow = order => ({
        id: String(order.number),
        number: order.number,
        customer: customers.get(order.customer),
        status: order.status,
        open: link(orderScene, {
            params: {number: order.number},
            title: 'Order ' + order.number,
        }),
    }),

    totalOf = order => money(order.items.reduce(
        (sum, item) => sum + item.quantity * PRICES[item.name], 0)),

    answerOf = order =>
        order.status === 'open' ? 'It ships once the order is paid.'
        : order.status === 'paid' ? 'It ships on the next working day.'
        : 'It is on its way.',

    reply = (order, changed) => {
        const
            words = answerOf(order).split(' '),
            message = {
                id: 'm' + order.next++, speaker: 'Desk', ai: true,
                text: words.shift(), status: 'writing',
            },
            timer = setInterval(() => {
                if (words.length > 0)
                    message.text += ' ' + words.shift()
                else {
                    message.status = 'said'
                    order.replying = false
                    clearInterval(timer)
                }
                void changed()
            }, 300)

        order.messages.push(message)
        order.replying = true
    }

export const
    homeScene = scene('home', () => ({
        orders: [...orders.values()].map(orderRow),
    })),

    orderScene =
        scene('order', ({seat = 'reader'}, {number}) => {
            const order = orders.get(number)
            if (!order)
                return refused('There is no order ' + number + '.', 'gone')
            const closed = order.status === 'open'
                ? undefined : 'The order is already paid.'

            const desk = conversation({
                title: 'Desk',
                messages: order.messages.map(message => ({
                    id: message.id,
                    speaker: message.speaker,
                    text: message.text,
                    status: message.status,
                    ...(message.by === seat ? {own: true} : {}),
                    ...(message.ai ? {ai: true} : {}),
                })),
                say: action(({text}, {changed}) => {
                    order.messages.push({
                        id: 'm' + order.next++,
                        speaker: seat === 'clerk'
                            ? 'Clerk' : customers.get(order.customer),
                        text, status: 'said', by: seat,
                    })
                    reply(order, changed)
                }, {
                    input: SAY,
                    description: 'Asks the desk about this order.',
                    off: order.replying
                        ? 'The desk is answering.' : undefined,
                }),
            })

            const tree = {
                customer: link(customerScene, {
                    params: {number: order.customer},
                    title: customers.get(order.customer),
                }),
                orders: link(homeScene, {title: 'All orders'}),
                order: group({
                    number: order.number,
                    status: order.status,
                    total: totalOf(order),
                }, {title: 'Order ' + order.number}),
                items: order.items.map(item => ({
                    id: item.id,
                    name: item.name,
                    quantity: item.quantity,
                    remove: action(() => {
                        order.items = order.items.filter(each => each !== item)
                    }, {description: 'Takes this item out.', off: closed}),
                })),
                desk: sidebar({value: desk, beside: true, after: true}),
                add: action(({name, quantity = 1}) => {
                    order.items.push({id: 'n' + order.next++, name, quantity})
                }, {title: 'Add an item', input: ADD, off: closed}),
                pay: action(() => { order.status = 'paid' }, {
                    description: 'Pays for the order.',
                    effect: 'destroy',
                    off: seat !== 'reader' ? 'Only the customer pays.'
                        : closed
                        ?? (order.items.length === 0
                            ? 'The order is empty.' : undefined),
                }),
                ship: action(() => { order.status = 'shipped' }, {
                    description: 'Sends the order to the customer.',
                    off: seat !== 'clerk' ? 'Only the shop ships.'
                        : order.status === 'open' ? 'The order is not paid yet.'
                        : order.status === 'shipped' ? 'It is on its way.'
                        : undefined,
                }),
            }

            return order.replying ? busy(tree) : tree
        }, {
            address: '/orders/{number}',
            params: {number: NUMBER},
            shapeParams: {number: 42},
        }),

    customerScene =
        scene('customer', (_, {number}) => {
            const name = customers.get(number)
            if (!name)
                return refused('There is no customer ' + number + '.', 'gone')
            return {
                name,
                orders: [...orders.values()]
                    .filter(order => order.customer === number).map(orderRow),
                home: link(homeScene, {title: 'All orders'}),
            }
        }, {
            address: '/customers/{number}',
            params: {number: NUMBER},
            shapeParams: {number: 7},
            context: {type: 'object'},
        })

export default [homeScene, orderScene, customerScene]
