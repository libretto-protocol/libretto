# Handover: Libretto, scenes, bindings, presenters and the command

5 December 2026, sixth handover. Written for a fresh session of a different agent (Codex), which has no memory of the
sessions before it and cannot message the other agent sessions on this machine: everything it needs is in this file,
`ROADMAP.md`, `open-questions.md`, the spec and the code. Earlier handovers are in git (`git log -- handover.md`).

## 1. Start here

- **Where:** the worktree `/home/gwn/proj/vili/libretto-scenes`, branch `scenes`. The folder `../libretto` has `main`
  checked out; `main` has been fast-forwarded to `scenes` at the author's word each time (last at `e66dc2e`). Work
  on `scenes`; fast-forward `main` (`git -C ../libretto merge --ff-only scenes`) only when the author says so. Never
  push.
- **Node 26:** `source ~/.nvm/nvm.sh && nvm use 26`. Dependencies are installed in both folders (`pnpm install`).
- **Checks:** there are five TypeScript projects. `tsconfig.json`, `node/tsconfig.json`, `site/tsconfig.json` and
  `web/tsconfig.json` pass; `test/tsconfig.json` fails, because the tests still use the API that was deleted. That is
  expected: do not fix it (section 2, tests). `pnpm typecheck` joins them with `&&` and so stops at the test project:
  check the other four one by one, `npx tsc -p <project>`.
- **How the author works:** one step at a time. Do one step, show it (the code that matters, what you tried and what it
  gave), commit it, and wait. Where the author weighs a decision, bring a pick, a runner-up and a short trade-off, and
  do not decide for them. Build when asked, or when the author has said to go ahead on that topic.
- **What is next:** address parameters (section 4). Their design was put to the author and is **waiting for a yes**;
  do not build it before the author answers. Then, in this order: a fetch adapter, `useScene` with a Next.js experiment
  on the counter, then the docs and the site, then the tests, which end this round of work. `ROADMAP.md` is the
  project's only list of work (there is no issue tracker): keep it current.

## 2. The author's rules

These come from the author's own instructions, which a fresh agent does not see elsewhere. Follow them.

- **Language:** everything in English: replies, code, comments, commit messages, docs. Nothing about the author (no
  name, no personal detail) in any file.
- **Tests wait entirely.** Do not write, update, run or delete any test until the author says so: they are designed at
  the very end of this round. Remind the author of this at the end of each reply ("Still waiting for your word: the
  tests."). When tests are taken up, no test is committed without the author's explicit yes in chat, given on a case
  that answers, specifically and briefly: what (each test by file and name, and how many); why (what it guards, the
  bug it would catch); fold (which existing tests cover it, and why it cannot be a case in one of them); level (why
  the cheapest level that catches it); cost (setup, I/O, timers, processes, said qualitatively); coupling (through the
  public interface, what it mocks); determinism (no sleeps, real clocks, randomness, order dependence); strength (what
  assertion fails, specific enough not to pass by accident); overlap with tooling (types, linter); net count (added
  against removed); weakening (why any changed or removed assertion is intended); scope (the narrowest command that
  runs it). A weak answer means fixing the test or dropping it, not padding the answer.
- **API:** minimal and elegant; no hidden defaults: what draws or carries something is always named. Backward
  compatibility is not a concern: make it as clean as it can be.
- **Examples:** JavaScript (a typed `.ts` twin only where types are the point), no comments beyond a header, within 80
  columns, in the author's `const` chains (see `examples/counter/app.js`). Every server takes `PORT` with a default,
  prints where it listens, and fails visibly. No argument parsing.
- **The command's help** (`libretto help`) is wrapped at 66 columns, short, and documents everything.
- **Verify before claiming;** say plainly what was not verified. Stop every server you start, by its process ID; never
  `pkill` a pattern that can match the author's processes or your own shell.
- **Commit after each piece of work.** Never commit the author's own uncommitted files or experiments.
- **Decisions** are recorded in `open-questions.md`, numbered (the latest is 23). A decision the author makes that
  reverses or settles one goes there.

## 3. Vili

Vili is the other project in `/home/gwn/proj/vili/vili`, the reason Libretto exists. It does not use Libretto's tools
much, but it uses Libretto's protocol: its own server implements read, act and check, with seats, `since`, held reads
(`wait`, `settled`) and `stale`. It links to the `../libretto` folder (`"libretto": "link:../../../libretto"`), so
what is on `main` is what Vili builds against.

- **What Vili asked for, and got:** `difference` and `view` as subpaths; `libretto(protocol)` over a protocol it
  implements; the web presenter as a component that draws a given tree and takes differences. It needs neither live
  updates over HTTP nor WebSockets.
- **What broke in Vili when `main` moved,** and is Vili's to move over: `packages/cli/src/agent-door.ts` imports
  `libretto/mcp` and `libretto/stdio` (now `libretto(protocol)` then `app.serve(mcp({…, asking}), stdio({context}))`),
  and `packages/core/test/seat-session.test.ts` imports `libretto/conformance`, which was deleted. Whether
  conformance comes back is open, with the tests.
- **Talking to Vili:** an earlier session messaged Vili's agent session directly. This session cannot. Where Vili's
  needs matter to a decision, ask the author, who relays. Do not change anything under `../vili`.

## 4. Next: address parameters (designed, waiting for the author's yes)

The aim: scenes at `/orders/{number}`, so that an app can have `/orders/42` and the shop its list of orders again.

```js
const orderScene = scene('order', ({seat}, {number}) => {
    const order = orders.get(number)
    if (!order) return refused('There is no order ' + number + '.', 'gone')
    return {customer: link(customerScene, {params: {number: order.customer}}), …}
}, {address: '/orders/{number}', params: {number: {type: 'integer'}}})
```

The picks put to the author, each with its runner-up:

1. **The handler takes the parameters as a second argument,** `(context, params)`. Runner-up: merged into the
   context.
2. **Each parameter has a JSON Schema in `params`;** `/orders/42` gives the integer 42, `/orders/abc` is refused
   `gone`. Without `params`, a string. The generator can read the types from an annotation.
3. **A handler may return `refused(sentence, code)`,** answered as the read's refusal (`gone`, `forbidden`). Today a
   handler can only return a tree. Runner-up: a separate `load(params, context)`.
4. **`link(scene, {params})`** writes the address; a scene with parameters cannot be a bare short-form link.
5. **`scenes` lists templates too,** with their `params`; `shape` runs a template scene on example parameters made
   from their schemas. Spec 6.9 changes (it now says such a scene "is not listed"). Runner-up: not listed, which
   leaves `resources` unable to route them and OpenAPI without their paths.
6. **`resources` matches paths against templates,** the longest fixed match winning as now; OpenAPI gets path
   parameters. `messages` and `mcp` carry whole addresses already and do not change.
7. **Objects:** `objects.order(context, {number: 42})`; in the command's shell, `app.order({number: 42})`.
   `$open('/orders/42')` still works.
8. **Left out:** query strings (an address is matched by its path), and a parameter over several segments.

After it, move the shop to `/orders/{number}` and `/customers/{number}` with its list of orders.

## 5. What is built

### The way in

`src/libretto.ts`; `serve` in `node/index.ts` (what `@viliai/libretto` resolves to under Node); the bindings and
`http` in `src/bindings.ts`.

```js
const app = await libretto(scenes, {types})        // scenes of this app
const app = await libretto(protocol)                // a protocol someone implements (src/watched.ts)
const app = await libretto(messages(), http(url, {headers: context => ({…})}))   // a server's, also in a browser
const app = await libretto(messages(), stdio(['node', 'server.js']))            // a program's (Node)

app.read / act / check / watch / changed / scenes / shape / close
app.toObjects()
app.handler(resources({swagger}), http({path}))          // (context, request) → [status, headers, body] | undefined
app.handler(mcp({name, version, origins}), http({path}))
app.handler(messages())                                   // (context, message, peer?) → answer | undefined
await app.serve(messages() | mcp(…), stdio({context}))    // Node; {close(), closed}
await app.serve(binding, http({port | socket, host, path, limit, context: request => …}))   // {url, swagger?, …}
```

- **Types:** `http({path})` is a mount (for `handler`); with `port` or `socket` it listens and needs `context`.
  `serve(resources(), stdio(…))` is a type error. Scenes are not generic, so an app's `Context` is `any`.
- **A protocol of one's own:** any object with `read`, `act` and `check`; `watch`, `changed`, `scenes`, `shape` and
  `close` may be left out. Without `watch`, watches are kept on this side: read again after each act taken through the
  app and on `changed()` (the HTTP client uses the same code). Every binding passes requests through untouched.
- **A remote app is a whole app:** objects, handlers and `serve` work on it, so it can be served on again. Only
  `messages()` reaches an app; `http+unix://` URLs work under Node through Node's own HTTP client.
- **The library's own HTTP server** (`node/http-server.ts`), used by `serve` and the command: 413 over the body limit
  (1 MB unless given), 404 where no handler answers, 500 as "The server failed." with the stack on the error stream.
  A context function refuses a request by throwing `refuse(status, sentence, headers?)` (`HTTPRefusal`): that status,
  its headers and a problem document, before any handler.

### Scenes and trees

- **`scene(name, handler, {address, context, inputs})`** (`src/scenes.ts`): the handler takes the context and returns
  a tree. The address is `/` plus the name; the scene named `home` is at `/`.
- **Trees** (`src/build.ts`): plain values or `state(value, schema)`; `action(fn, {title, description, input, output,
  effect, off})`, the handler first; `link(sceneOrAddress, {title, description})`; `talk`, `card`, `field`, `image`.
  A function is an action and a scene a link, as short forms. A short-form function with a parameter takes its input
  from the scene's `inputs`, the generator, or its own defaults (`src/defaults.ts` reads `fn.toString()`).
- **An action's handler is given `{changed}`** beside its arguments (`ActionTools`): for what it goes on changing after
  it answers, as the shop's desk writing its reply word by word.
- **The protocol** (`protocolOf`): stateless; a version is a hash of the tree; a read is whole, or an empty difference
  where `since` is the version now. Act and check judge alike: `stale`, `gone`, `off`, `invalid`. `watch` tells a
  watcher at once and each time the version moves; a taken act rereads every watch before it answers; rereads run one
  after another.
- **Shapes** (`src/shape.ts`): a scene's handler is run once on an example of its context; every later tree keeps its
  kinds (`null` for "not there now"). Inside a row or a named part a member may be absent, and an unseen one is learned
  and held; a scene's own members stay strict. The published schema requires only `$` of a named part and nothing of a
  row. `toOpenAPI(shapes, {title, version, base})`.
- **The generator** (`node/generator.ts`): TypeScript 6.0.3's checker (`typescript-6`) reads contexts and inputs from
  annotations or defaults; `libretto types app.ts --out app.types.json [--check]`.
- **Objects** (`src/objects.ts`): a function per scene, `$open(address, context)`, `$protocol`. An open scene watches
  itself and updates in place (rows by `id`); `$version`, `$subscribe(callback) → off`, `$close()`; one address and
  context share one counted object.

### Bindings

- **`messages`** (`src/messages.ts`, `bindings/messages.md`): `{id, read|act|check|watch|unwatch|scenes|shape}`;
  answers carry the `id`; a watch's notices are `{"watch": id, …}` over a connection (stdio), refused over HTTP.
- **`resources`** (`src/resources.ts`, `bindings/http.md`): `GET` a scene's address, `POST` an action's path under it
  with the arguments as the body; `If-Match` strict (the scene is read before acting); `Libretto-Request: check`;
  `moved` as 200; refusals as problem documents; a mount path from the transport; OpenAPI and Swagger UI under
  `/.libretto/` with `swagger: true`. It reaches only listed scenes, without queries.
- **`mcp`** (`src/mcp.ts`, `bindings/mcp.md`): four tools (`read`, `act`, `destroy`, `check`), questions to the person
  through `asking`; over HTTP POST only, 202, 400, 405, and the `Origin` rule (`origins`).

### Presenters

- **Web** (`web/`, `@viliai/libretto/web`, its own type-check with the DOM): `present(element, tree, {act, open, href,
  renderers, root})` draws a given tree, read-only without `act`; `update(changes)`, `replace(tree)`. Values, groups
  (`dl`), lists (`ul`; plain rows as a table with their actions in the last cell), actions (buttons, or forms from
  their input schema), links, `talk`, `card`, `field`, `image`; `off` and refusals with `issues` shown. It patches its
  element in place and listens on it alone (`data-act`, `data-set`, `data-to`). `mount(element, app, context,
  {renderers, scenes})` follows the hash and rereads on focus. `web/libretto.css` keys on `data-kind`.
- **Terminal** (`terminal/`, `@viliai/libretto/terminal`; `node/terminal.ts`; `libretto <target> engage terminal`):
  each action printed where the tree has it as the `/` command that takes it; a list's row actions once under it,
  after a blank line, as `For any row, by its number or id:`; links with their command; a talk by speaker. The session
  watches its scene, prints the page whole, then only the blocks that changed; `:open`, `:back`, `:redraw`, `:help`,
  `:quit`; presenters of one's own for a scene or a named part (`TerminalLook`).

### The command (`node/cli.ts`)

`libretto <target> [engage [objects|protocol|messages|terminal]]`, `libretto <target> serve <target>...`, `libretto
types`, `libretto help`. A target is an app module, or a binding and a transport: `http://host:port/path`,
`http+unix://%2Fa.sock/path`, `stdio://cmd args/` (the first word ending in `/` ends the command), or `stdio://`, this
process's own. Serve targets on one port share a server, longest path first. Options: `--context` (JSON, or a module
whose default export is the context or a function of each request), `--header`, `--limit`, `--swagger`, `--watch`,
`--name`, `--version`. Engage greets and prompts only on a terminal; messages are indented and coloured there.

### Examples

| Folder | What |
| --- | --- |
| `examples/counter/` | `app.js` (with schemas), `app.ts` and `app.types.json` (typed), `node.js` (the protocol and objects from Node), `server.js` (a server of its own: resources, MCP and messages), `browser.js` with `page.html` (the web presenter) |
| `examples/shop/` | `app.js`: the order at `/` (customer, order, items, a talk with the desk, add, pay, ship) and the customer at `/customer`; two seats by the context (`{"seat": "clerk"}`); `browser.js` with `page.html` (`?as=clerk`), whose page rereads once a second for the desk's reply |

Run them with the command, for example `node node/cli.ts examples/shop/app.js engage terminal`, or
`PORT=8790 node examples/shop/browser.js`.

## 6. The spec and the bindings

`spec.md` and `bindings/*.md` were brought up to date with the library on 5 December 2026: watch (6.8), scenes and
shape (6.9) as optional requests, the bindings as they are (`messages.md` new, `http.md` rewritten for `resources`,
`mcp.md` with HTTP and without the map's tools and the MCP App). Vili uses the protocol, so the spec must stay current:
any change to what travels (a request, an answer, a binding's form) goes into the spec in the same piece of work.
Address parameters will change spec 6.9 and `bindings/http.md`.

The README, `open-questions.md` (decisions 17 to 22 describe the direction of the unmerged branch `serve-and-mount`)
and the site still describe the deleted layer: that is the docs work, after the experiments.

## 7. Things learned the hard way

- **`terminal/text.ts` uses non-breaking spaces** inside commands, so that a command is never broken when a line is
  wrapped; an edit that matches that code must keep them.
- **The terminal session splits a page into blocks at empty lines** to print only what changed: a presenter that wants
  a blank-looking line inside one block writes a single space. A block is named by its first line's key, or by its
  command where it starts with `/`.
- **Testing a terminal:** pipe lines in for a script; for a real terminal use `script -qfc "<command>" /dev/null` and
  feed it keys with pauses.
- **Testing the web presenter:** start the example server in the background, open it in a browser, and stop it by its
  process ID afterwards.
- **curl's `--retry` repeats a request answered 500,** which looks like a hang or a repeated answer.
- **A Unix socket's path** must be short (about 108 bytes on Linux): use a relative path from a short folder.
- **`pnpm install` reports esbuild's build script as skipped;** nothing uses esbuild now, and removing it from
  `devDependencies` is on the roadmap. Do not approve build scripts without the author.
- **`../libretto/examples/react/`** holds untracked `node_modules` and `dist` of a deleted example; it is the author's to
  delete.
