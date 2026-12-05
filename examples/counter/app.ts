import {scene} from '@viliai/libretto'

const db = {up: 0, down: 100}

export const
    homeScene =
        scene('home', ({userName = ''}) => ({
            greeting: 'Welcome ' + userName,
            counterOneScene,
            counterTwoScene,
        })),

    counterOneScene =
        scene('counterOne', () => ({
            counter: db.up,
            increment: ({step = 1}) => { db.up += step },
            reset: () => { db.up = 0 },
            homeScene,
        })),

    counterTwoScene =
        scene('counterTwo', () => ({
            counter: db.down,
            decrement: ({step = 1}) => { db.down -= step },
            reset: () => { db.down = 100 },
            homeScene,
        }))

export default [homeScene, counterOneScene, counterTwoScene]
