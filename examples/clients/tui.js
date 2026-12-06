// libretto 8080
import {mountTerminal} from '@viliai/libretto/web'
import '@viliai/libretto/web/terminal.css'
import {libretto} from '@viliai/libretto'

await mountTerminal(document.querySelector('main'), await libretto(8080), {}, {
    mode: 'tui',
    address: '/',
})
