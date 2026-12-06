# Roadmap

Libretto keeps no issue tracker. This file is the list of what comes next, in order, and what waits. A piece of work
that is done leaves it; the history says when.

## Next, in this order

1. **The showcase:** MCP Apps await library support. Live source editing follows the working clients.
2. **The website:** update the public pages to match the working showcase, current library and supported bindings.
3. **A fetch adapter:** a Web `Request` in and a `Response` out around `app.handler`, the shape Next.js route handlers,
   Remix, Hono, Bun, Deno and Cloudflare Workers expect.
4. **A React experiment with server rendering:** the counter in Next.js, a server component
   reading the scene in-process and a client component going on from the same tree and version, to see whether one
   definition for the interface, an agent and an API holds up in a framework. It needs a way to start a client from a
   given tree. Prior art: `git show fec378e:examples/react/src/libretto.ts`.
5. **Remaining docs:** reconcile the README and earlier decisions with the current library. Talk and card stay in
   the core (decision 23). Restore any documentation removed with decision 16 that still describes them.
6. **Tests,** designed last, which end this round: none are written, run or changed before then. Whether
   `conformance` comes back is decided with them (a test of Vili's imports it).

## Waiting

- **A state's words in the terminal:** the web face and the HTML binding label a value by its `title` (decision 37); the
  command line and the TUI still use its key.

- Discuss a simple live game, with poker as one candidate. What should each player see update when another player acts?

- **Reads of one part** (`part`) and of a long list's last rows (`last`), which the spec has and the scene protocol
  does not honour. The MCP binding's `read` tool still describes them.
- **What the `rest` binding lacks:** `since` and held reads, `Idempotency-Key`, `HEAD` and `304`, and CORS.
- **Value types in shapes:** a number and a string are the same kind to the skeleton.
- **Asking before an action that cannot be undone** in the web presenter, as the terminal does.
- **Live updates in browsers** (Vili needs none): a WebSocket or an event stream beside `POST` would carry a watch's
  notices; until then a page rereads on focus, or as often as it chooses.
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
