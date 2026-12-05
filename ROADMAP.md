# Roadmap

Libretto keeps no issue tracker. This file is the list of what comes next, in order, and what waits. A piece of work
that is done leaves it; the history says when.

## Next

- **Tests,** designed once the API stands: none are written, run or changed before then.
- **The docs:** the README, `bindings/*.md`, `open-questions.md`, the site and the spec still describe the layer that
  was deleted, and link the showcase that was. The spec's section 6 does not define `watch` yet.
  Talk and card stay in the core (decision 23): any document about them that went with decision 16 comes back.

- **Shapes and members that may be absent.** A scene's shape is found by running it once, and every later tree must
  keep it, `null` standing for "not there now". A list that is empty then, or a row whose member is left out (a talk
  line's `own`, `ai` or `reason`, which spec 7.1 lets a line leave out), makes a later tree fail: "is not in the
  scene's shape". A real talk meets this at once.

## Waiting

- **Live updates in browsers** (Vili needs none: its pages, agents and guests have their own channels, and its held reads wait inside a plain request): a server can send nothing unasked over HTTP's `POST`, so a browser's objects follow
  only what they do themselves, and `changed()`. A WebSocket (Node has the client built in, not the server: a library
  such as `ws`, or framing by hand) or an event stream beside `POST` would carry a watch's notices.
- **`useScene` for React,** rebuilt on the new client. Prior art: `git show fec378e:examples/react/src/libretto.ts`.
- **Reads of one part** (`part`) and of a long list's last rows (`last`), which the spec has and the new protocol does
  not honour. The MCP binding's `read` tool still describes them.
- **Address parameters** (`/orders/{number}`), and a `load` that brings per-request data (the order) into the context.
- **An integer type for TypeScript inputs:** `number` lets `1.5` pass.
- **The generator on TypeScript 7's own API,** once one exists.
- **Choosing HTTP methods per action** (`DELETE` for `effect: 'destroy'`), which only the app could make REST.
- **A presenter and a page on the client side:** the web face and the terminal presenter were deleted with the old
  layer. Whether a server offers a `page` comes back here.
- **The shop, rebuilt** from the counter.
