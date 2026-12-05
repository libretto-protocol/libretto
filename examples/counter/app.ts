// A home and two counters, each with a count of its own: one goes up from 0,
// the other down from 100. The types are the code's own: the generator reads
// them for the preview, Swagger included.
import {scene, state, type Scene} from '@viliai/libretto'

const db = {up: 0, down: 100}

export const
    // Two scenes that link to each other need a type on one of them, or
    // TypeScript cannot tell either's type.
    homeScene: Scene =
        scene('home', ({userName = ''}) => ({
            greeting: state('Welcome ' + userName, {title: 'Greeting'}),
            incrementScene,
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
