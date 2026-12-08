/**
 * The presenter, for a browser: `present` draws a given tree into an element (present.ts), `mount` connects it to an
 * app (mount.ts), and `mountMcpApp` to the host that draws it as an MCP App (mcp-app.ts). It needs the DOM, so it is an
 * entry of its own, `@viliai/libretto/web`, with its stylesheet beside it, `web/libretto.css`.
 */
export { h, present, webPresenter, type At, type Face, type PresentOptions, type Presenter, type Renderer } from './present.ts';
export { mountTerminal } from './terminal.ts';
export { cliPresenter, tuiPresenter } from '../terminal/index.ts';
export { mount, type MountOptions, type Mounted } from './mount.ts';
export { mountMcpApp } from './mcp-app.ts';
