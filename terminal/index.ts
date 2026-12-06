/**
 * The terminal presenter: a scene printed as a page a person reads, each action as the `/` command that takes it,
 * where the tree has it, a row's on the row's line (text.ts); a session that holds a scene of an app, prints what
 * changes, and handles what is typed (session.ts). It knows nothing of Node: `node/terminal.ts` gives it a real
 * terminal, and `libretto <target> engage terminal` runs that.
 */
export { Session, type SessionApp, type SessionEdges, type TerminalLook } from './session.ts';
export { COLUMNS, ask, cardTerminalPresenter, commandLines, commands, helpText, partPresenters, talkTerminalPresenter, terminalPresenter, typedOf, words, wrap, type Asked, type Command, type Style, type StyleKind, type TerminalPresented, type TerminalPresenter } from './text.ts';
export { Tui, type CollapseMode, type TuiKey } from './tui.ts';
