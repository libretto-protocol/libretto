// Two scenes, each with a counter of its own: one goes up from 0, the other
// down from 100.
import {action, link, scene} from '@viliai/libretto'

const
    STEP = {
        type: 'object',
        properties: {step: {type: 'integer', minimum: 1}},
        required: ['step'],
    },

    db = {up: 0, down: 100}

export const
    incrementScene =
        scene('increment', ({userName}) => ({
            greeting: 'Welcome ' + userName,
            counter: db.up,
            increment:
                action(({step}) => { db.up += step }, {input: STEP}),
            decrementScene: link(decrementScene),
        })),

    decrementScene =
        scene('decrement', ({userName}) => ({
            greeting: 'Welcome ' + userName,
            counter: db.down,
            decrement:
                action(({step}) => { db.down -= step }, {input: STEP}),
            incrementScene: link(incrementScene),
        })),

    unauthorizedScene =
        scene('unauthorized', ({userName}) => ({
            greeting: 'Not you, ' + userName,
        }))

export default [incrementScene, decrementScene, unauthorizedScene]
