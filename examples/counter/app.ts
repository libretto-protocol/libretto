// A home and two counters, each with a count of its own: one goes up from 0,
// the other down from 100. The types are the code's own: the generator reads
// them for the preview, Swagger included.
import {link, scene, state} from '@viliai/libretto'

const db = {up: 0, down: 100}

export const
    homeScene =
        scene('home', ({userName = ''}) => ({
            greeting: state('Welcome ' + userName, {title: 'Greeting'}),
            incrementScene: link(incrementScene, {
                title: 'Count up',
                description: 'A counter that goes up from 0.',
            }),
            decrementScene,
        })),

    incrementScene =
        scene('increment', () => ({
            counter: db.up,
            increment: ({step = 1}) => { db.up += step },
            reset: () => { db.up = 0 },
            homeScene,
        })),

    decrementScene =
        scene('decrement', () => ({
            counter: db.down,
            decrement: ({step}: {step: number}) => { db.down -= step },
            reset: () => { db.down = 100 },
            homeScene,
        }))

export default [homeScene, incrementScene, decrementScene]
