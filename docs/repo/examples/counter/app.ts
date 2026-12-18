// A home and two scenes that change one count: one counts up, the other down.
import {scene} from '@viliai/libretto'

let counter = 0

export const
    homeScene =
        scene('home', ({userName = ''}) => ({
            greeting: 'Welcome ' + userName,
            counterOneScene,
            counterTwoScene,
        })),

    counterOneScene =
        scene('counterOne', () => ({
            counter,
            increment: ({step = 1}) => { counter += step },
            reset: () => { counter = 0 },
            homeScene,
        })),

    counterTwoScene =
        scene('counterTwo', () => ({
            counter,
            decrement: ({step = 1}) => { counter -= step },
            reset: () => { counter = 0 },
            homeScene,
        }))

export default [homeScene, counterOneScene, counterTwoScene]
