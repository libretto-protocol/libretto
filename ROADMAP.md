# Roadmap

Libretto keeps no issue tracker. This file is the list of what comes next, in order, and what waits. A piece of work
that is done leaves it; the history says when.

## Mail and a live game

- Draw menus and talks in the web presenter and TUI as described in decision 30. Replace automatic talk sidebars
  with explicit placement and migrate callers of any action whose path changes.
- Generalize `talk.say` and the composers for additional arguments, wrapping and multiline editing (decision 31).
- Build the mail example around reading and replying. Keep folders across the top, threads on the left and the
  conversation in the main area. New mail asks for To, Subject and a body together.
- Discuss a simple live game, with poker as one candidate. What should each player see update when another player acts?

## Next, in this order

1. **The showcase:** connect Messages, Protocol, Objects and HTTP under Programs, and MCP tools under Models. MCP App and WebMCP
   await library support. Live source editing follows the working clients.
2. **A fetch adapter:** a Web `Request` in and a `Response` out around `app.handler`, the shape Next.js route handlers,
   Remix, Hono, Bun, Deno and Cloudflare Workers expect.
3. **A React experiment with server rendering:** the counter in Next.js, a server component
   reading the scene in-process and a client component going on from the same tree and version, to see whether one
   definition for the interface, an agent and an API holds up in a framework. It needs a way to start a client from a
   given tree. Prior art: `git show fec378e:examples/react/src/libretto.ts`.
4. **The docs and the site:** the README, `open-questions.md` (decisions 17 to 22 are the unmerged branch's) and the
   site still describe the layer that was deleted, and describe the earlier showcase. Talk and card stay in the core
   (decision 23): any document about them that went with decision 16 comes back.
5. **Tests,** designed last, which end this round: none are written, run or changed before then. Whether
   `conformance` comes back is decided with them (a test of Vili's imports it).

## Waiting

- **Reads of one part** (`part`) and of a long list's last rows (`last`), which the spec has and the scene protocol
  does not honour. The MCP binding's `read` tool still describes them.
- **What the `rest` binding lacks:** `since` and held reads, `Idempotency-Key`, `HEAD` and `304`, CORS, and
  addresses with queries.
- **Value types in shapes:** a number and a string are the same kind to the skeleton.
- **Asking before an action that cannot be undone** in the web presenter, as the terminal does.
- **Live updates in browsers** (Vili needs none): a WebSocket or an event stream beside `POST` would carry a watch's
  notices; until then a page rereads on focus, or as often as it chooses.
- **An integer type for TypeScript inputs:** `number` lets `1.5` pass.
- **The generator on TypeScript 7's own API,** once one exists.
- **Choosing HTTP methods per action** (`DELETE` for `effect: 'destroy'`), which only the app could make REST.
