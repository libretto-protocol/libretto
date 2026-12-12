# Roadmap

Libretto keeps no issue tracker. This file is the list of what comes next, in order, and what waits. A piece of work
that is done leaves it; the history says when.

## Next, in this order

1. **Merge the branch `messages`** (decision 50: a conversation's `lines` is `messages`, `say` takes `text`)
   together with Vili's side of the rename, at the author's word. Not before: Vili builds against `main`.
2. **The showcase:** live source editing follows the working clients.
3. **Tests,** designed last, which end this round: none are written, run or changed before then. Whether
   `conformance` comes back is decided with them (a test of Vili's imports it).

## Waiting

- Discuss a simple live game, with poker as one candidate. What should each player see update when another player acts?
  Weigh with it whether a scene is told when a seat opens it and when it leaves (decision 47): who is at the table, a
  player who left sitting out. Reliable only where a watch is open; over plain HTTP, a time limit.

- **What the `rest` binding lacks:** `since` and held reads, `Idempotency-Key`, `HEAD` and `304`, and CORS.
- **Value types in shapes:** a number and a string are the same kind to the skeleton.
- **Asking before an action that cannot be undone** in the web presenter, as the terminal does.
- **Live updates in browsers** (Vili needs none): a page over HTTP now follows its scenes with held reads. A
  WebSocket or an event stream beside `POST` would carry a watch's notices with no read sent again. Five places
  still read again beside the held reads, which make them unneeded: `web/terminal.ts` (`refreshInterval`),
  `web/mount.ts` (on focus), `site/webmcp-preview.ts`, `site/presenter.html` and `react/refresh.ts`.
- **An integer type for TypeScript inputs:** `number` lets `1.5` pass.
- **The generator on TypeScript 7's own API,** once one exists.
- **The benchmark:** does a model do better with a scene's state, actions and reasons for an action being off, than
  with a tool for each endpoint, or than through a browser? Nobody has measured it, and the answer is to be published
  either way. A plan in the old API's terms is at `git show 6496db3:measure/benchmark.md`.
- **WebMCP:** the draft's own sentences for its hints, asking before a `destroy` action in a browser that has WebMCP,
  and the browser's own agent using the page.
- **The MCP binding over HTTP:** authorization, and trials in more hosts than the one tried once.
- **The terminal** (noted 4 December 2026, not rechecked since): an argument left out is not asked for, and a choice
  is not listed when its command is typed bare.
- **A public name, and a media type** once the name is settled.
- **Choosing HTTP methods per action** (`DELETE` for `effect: 'destroy'`), which only the app could make REST.
