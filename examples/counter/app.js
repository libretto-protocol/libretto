// A home and two counters, each with a count of its own: one goes up from 0,
// the other down from 100.
import {action, scene, state} from '@viliai/libretto'

const
    CONTEXT = {
        type: 'object',
        properties: {userName: {type: 'string'}},
        required: ['userName'],
    },

    STEP = {
        type: 'object',
        properties: {step: {type: 'integer', minimum: 1}},
        required: ['step'],
    },

    db = {up: 0, down: 100}

export const
    homeScene =
        scene('home', ({userName}) => ({
            greeting: state('Welcome ' + userName, {
                type: 'string',
                title: 'Greeting',
            }),
            incrementScene,
            decrementScene,
        }), {address: '/', context: CONTEXT}),

    incrementScene =
        scene('increment', () => ({
            counter: state(db.up, {type: 'integer', title: 'Count'}),
            increment:
                action(({step}) => { db.up += step }, {input: STEP}),
            reset: () => { db.up = 0 },
            homeScene,
        }), {context: CONTEXT}),

    decrementScene =
        scene('decrement', () => ({
            counter: state(db.down, {type: 'integer', title: 'Count'}),
            decrement:
                action(({step}) => { db.down -= step }, {input: STEP}),
            reset: () => { db.down = 100 },
            homeScene,
        }), {context: CONTEXT}),

    unauthorizedScene =
        scene('unauthorized', ({userName}) => ({
            greeting: 'Not you, ' + userName,
        }))

export default [homeScene, incrementScene, decrementScene, unauthorizedScene]
