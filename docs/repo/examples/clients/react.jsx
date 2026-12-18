// Serve a React build with a <main> at http://127.0.0.1:5173, beside the
// app's presenter.jsx.
import {createRoot} from 'react-dom/client'
import {libretto} from '@viliai/libretto'
import Presenter from './presenter.jsx'

const app = await libretto(8080)

createRoot(document.querySelector('main'))
    .render(<Presenter app={app.toObjects()} />)
