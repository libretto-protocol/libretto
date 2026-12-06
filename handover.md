# Handover: Libretto, scenes, bindings, presenters and the command

6 December 2026, ninth handover. The next work is the website structure and showcase design pass. Read this file first, then `ROADMAP.md`.
Earlier handovers are in git (`git log -- handover.md`).

## 1. Start here

- **Where:** the worktree `/home/gwn/proj/vili/libretto-scenes`, branch `scenes`. The folder `../libretto` has `main`
  checked out at `4d33604`. The saved project opens in that sibling checkout. Use `libretto-scenes` for
  repository work. Fast-forward `main` only at the author's word. Never push.
- **Node 26:** `source ~/.nvm/nvm.sh && nvm use 26`. Dependencies are installed in both folders (`pnpm install`).
- **Checks:** there are six TypeScript projects. `tsconfig.json`, `node/tsconfig.json`, `site/tsconfig.json`,
  `web/tsconfig.json` and `react/tsconfig.json` pass; `test/tsconfig.json` fails, because the tests still use the API that was deleted. That is
  expected: do not fix it (section 2, tests). `pnpm typecheck` joins them with `&&` and so stops at the test project:
  check the other five one by one, `npx tsc -p <project>`.
- **How the author works:** one step at a time. Do one step, show it (the code that matters, what you tried and what it
  gave), commit it, and wait. Where the author weighs a decision, bring a pick, a runner-up and a short trade-off, and
  do not decide for them. Build when asked, or when the author has said to go ahead on that topic.
- **Implementation checkpoint:** `d679e0e` on `scenes`. Counter, Order and Mail share live state across the
  Humans, Sys Admins, Programs and Models doors. HTML, generated web, React (Counter and Order), TUI and CLI
  are live. Programs has the Messages, Protocol and Objects shells and the REST explorer with Swagger.
  Models has an inline MCP explorer, native WebMCP and a localhost-only link that starts the official npm MCP
  Inspector in a new tab connected to the selected app. The Inspector is owned by the showcase process.
  The code panels use a single local server example on port 8080 and short client targets. Keep that contract.
  The five non-test TypeScript checks passed. The local walkthrough servers are stopped.
- **Composer and mail:** decision 31 is implemented. The line-oriented CLI accepts named arguments in a focused talk.
  Multiline talks in the TUI and browser use Enter for paragraphs and have an explicit submit control.
  Mail marks the current folder and thread independently with `sidebar.current` (spec 7.6).
  Decision 33 is implemented in `examples/mail/app.js`. Run `node node/cli.ts examples/mail/app.js engage tui`
  for the native terminal, or `node examples/mail/browser.js` for the browser and server-rendered HTML.
  The latter serves both views of the same in-memory mailbox, at `/` and `/html/`. Select Save draft under Delivery
  to keep an unfinished message. Sending with missing fields keeps the draft and shows what it needs.
- **Start the next session with the website pass below.** The site runs with `node node/site.ts` on Node 26.
  Make the authorized structure and design changes, walk through them in the browser, show and commit the result,
  and wait for paragraph-by-paragraph instructions. The public copy and examples still need a later review.

### Website structure and showcase design

1. Remove Compare and Review from the current tree. Delete `site/compare.html` and the Review source
   `prior-art.md`, which is currently shown by `site/spec.ts`. Keep those artifacts in Git history only.
   Remove the Review entry and special case in `site/spec.ts`, remove dead links in the remaining pages and README,
   and preserve historical references in decision and benchmark notes as historical references.
   The two files can be recovered from `d679e0e`. The benchmark plan and decision history are separate artifacts.
2. The shared header, in order, is **Libretto · Showcase · SDK · Spec**. Keep **Working draft · version 0**.
   Rename the Library label to SDK across the retained headers. Keep `site/library.html` as the existing URL
   unless changing it becomes necessary. Remove the other header links, including Code. Match the gap from the
   homepage header to its hero heading to the current SDK page. Preserve the Spec page's spacing.
3. Replace the showcase dropdown with a single-choice segmented control in the same visual style as the
   Humans presenter tabs. The app labels are **Counter**, **Simple Shop** and **Email Client**. Preserve the
   app IDs `counter`, `order`, `mail`, the existing deep links and app-specific state and activity behavior.
   Separate the app choices from **Show app's code** with a horizontal rule. Open the code in a modal with
   two tabs for the app and server files. Use filenames that match the copyable snippets, including the
   current `server.js` that runs once on port 8080. Preserve keyboard navigation, Escape and focus return.
4. Order the Humans presenters **Generated web app**, **Server-rendered HTML**, **Custom React app**. Display
   **SysAdmins** as one word. Give all three Humans previews a sensible shared minimum height, with Counter
   as the easiest visual check. The sizing observer in `site/showcase.ts` writes an inline iframe height from
   the body, and `site/site.css` supplies the current bounds. Inspect loading, short content and long scenes.
   Keep the existing app-specific availability of the React presenter.
5. Do a restrained polish pass across the showcase. Bring Messages and the other Programs shell inputs into
   the same visual language as the SysAdmins CLI. Inspect `web/terminal.css` and the terminal preview before
   styling. Restyle Restart session and Restart shell, modal controls and the JSON textareas as a consistent
   set. Preserve the live behavior and desktop ordering of the working demo and responses on the left, with
   the terminal command first and then the alternative code on the right. Keep the local Inspector link
   opening the official tool, and keep the minimal copyable connection examples.
6. Verify all four navigation entries, the modal and keyboard behavior, app switching, Counter's three
   preview heights and the Programs shell on desktop and at a narrow width. Check that remaining links resolve.
   The next review will supply individual paragraph edits. Leave the broader website copy, the remaining
   roadmap items and the tests for their own steps.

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
- **Decisions** are recorded in `open-questions.md`, numbered (the latest is 35). A decision the author makes that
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
  `libretto/mcp` and `libretto/stdio` (now `libretto(protocol)` then `app.serve('stdio', 'mcp', {context, asking, …})`),
  and `packages/core/test/seat-session.test.ts` imports `libretto/conformance`, which was deleted. Whether
  conformance comes back is open, with the tests.
- **Talking to Vili:** an earlier session messaged Vili's agent session directly. This session cannot. Where Vili's
  needs matter to a decision, ask the author, who relays. Do not change anything under `../vili`.

## 4. Address parameters

The shop has a list of orders at `/`, orders at `/orders/{number}` and customers at `/customers/{number}`.
A scene handler takes `(context, params)` and can return `refused(sentence, 'gone' | 'forbidden')`.
`scene()` takes `address`, the parameter schemas in `params`, and optional representative `shapeParams`.
The library takes string parameters and safe decimal integers. Query matching and multi-segment parameters are out
of this step. The decisions are in `open-questions.md` (24).

`link(scene, {params})`, `objects.order(context, {number: 42})` and the command's `app.order({number: 42})`
all form a concrete address. `scenes` and `shape` publish templates and parameter schemas. HTTP chooses a scene by
its longest matching prefix and gives literals priority at equal depth. OpenAPI includes both the scene's parameters
and any row ID in an action's path.

## 5. What is built

### The way in

`src/libretto.ts`; `serve` in `node/index.ts` (what `@viliai/libretto` resolves to under Node); the bindings and
`http` in `src/bindings.ts`.

```js
const app = await libretto(scenes, {types})        // scenes of this app
const app = await libretto(protocol)                // a protocol someone implements (src/watched.ts)
const app = await libretto(url, {headers: context => ({…})})   // a server's, also in a browser
const app = await libretto(stdio(['node', 'server.js']))            // a program's (Node)

app.read / act / check / watch / changed / scenes / shape / close
app.toObjects()
app.handler(rest({swagger}), http({path}))          // (context, request) → [status, headers, body] | undefined
app.handler(mcp({name, version, origins}), http({path}))
app.handler(messages())                                   // (context, message, peer?) → answer | undefined
await app.serve('stdio', 'mcp', {context})    // Node; {close(), closed}
await app.serve(url, binding, {limit, context: request => …})   // {url, swagger?, …}
```

- **Types:** `http({path})` is a mount (for `handler`); with `port` or `socket` it listens and needs `context`.
  `serve('stdio', 'rest')` is a type error. Scenes are not generic, so an app's `Context` is `any`.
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
  context share one counted object. Actions expose current `input`, `off`, `title` and `description`; links expose
  `title` and `description`.

### Bindings

- **`messages`** (`src/messages.ts`, `bindings/messages.md`): `{id, read|act|check|watch|unwatch|scenes|shape}`;
  answers carry the `id`; a watch's notices are `{"watch": id, …}` over a connection (stdio), refused over HTTP.
- **`rest`** (`src/resources.ts`, `bindings/http.md`): `GET` a scene's address, `POST` an action's path under it
  with the arguments as the body; `If-Match` strict (the scene is read before acting); `Libretto-Request: check`;
  `moved` as 200; refusals as problem documents; a mount path from the transport; OpenAPI under `/.libretto/`, alongside Swagger UI when `swagger: true`. It reaches listed scenes and their templates, without queries.
- **`html`** (`node/html.ts`, `bindings/html.md`): scene GET, native form POST with the version and action path, and
  a 303 to the next read. Node's `presenters` option and the CLI's `--presenter` module customize individual scenes.
- **`mcp`** (`src/mcp.ts`, `bindings/mcp.md`): four tools (`read`, `act`, `destroy`, `check`), questions to the person
  through `asking`; over HTTP POST only, 202, 400, 405, and the `Origin` rule (`origins`).

### Presenters

- **Web** (`web/`, `@viliai/libretto/web`, its own type-check with the DOM): `present(element, tree, {act, open, href,
  renderers, root})` draws a given tree, read-only without `act`; `update(changes)`, `replace(tree)`. Values, groups
  (`dl`), lists (`ul`; plain rows as a table with their actions in the last cell), actions (buttons, or forms from
  their input schema), links, `talk`, `card`, `field`, `image`; `off` and refusals with `issues` shown. It patches its
  element in place and listens on it alone (`data-act`, `data-set`, `data-to`). `mount(element, app, context,
  {renderers, scenes})` follows the hash and rereads on focus. `web/libretto.css` keys on `data-kind`.
- **TUI** (`terminal/tui.ts`, `node/tui.ts`, `libretto <target> engage tui`): action fields sit beside their button. Tab visits each control, arrows or `hjkl` navigate, Enter edits or activates, and `H` opens help. Scenes with sidebars put H Help in the bottom-left corner of the sidebar layout and show status below the address. Each action keeps its values for the session. Destructive actions ask for confirmation. HTTP scenes refresh every second; typing survives changes to other parts of the scene. Talks render in scene order. A talk at the end of a region fills its remaining rows regardless of focus. Its transcript scrolls above the composer. Tab reaches talk actions and composer fields directly. Left and Right move along a horizontal bar. Ctrl+T and Ctrl+R cycle panes in either direction, including while editing. Digits select panes outside editing, and Ctrl+digit selects them where the terminal forwards the chord. Esc leaves typing. Scrolling up holds the reading position as replies arrive.
- **CLI** (`terminal/`, `@viliai/libretto/terminal`; `node/terminal.ts`; `libretto <target> engage cli`):
  each action printed where the tree has it as the `/` command that takes it; a list's row actions once under it,
  after a blank line, as `For any row, by its number or id:`; links with their command; each talk with its `:t` command. `:t desk` opens the transcript, accepts plain messages and prints each completed line once. `:back` returns to the same scene. The session
  watches its scene, prints the page whole, then only the blocks that changed; `:open`, `:back`, `:redraw`, `:help`,
  `:quit`; presenters of one's own for a scene or a named part (`TerminalLook`).

### The command (`node/cli.ts`)

`libretto <target> [engage [objects|protocol|messages|tui|cli|terminal|mcp|rest|html]]`, `libretto <target> serve <target>...`, `libretto
types`, `libretto help`. A target is an app module, or a transport followed by an optional binding: `http://host:port/path`,
`http+unix://%2Fa.sock/path`, `stdio://cmd args/` (the first word ending in `/` ends the command), or `stdio://`, this
process's own. Serve targets on one port share a server, longest path first. Interactive input and output select the TUI by default. Pipes select the slash-command CLI. Explicit `engage terminal` remains an alias for `engage cli`. Options: `--context` (flat key=value pairs, JSON, or a module
whose default export is the context or a function of each request), `--header`, `--limit`, `--swagger`, `--presenter`, `--watch`,
`--name`, `--version`. Engage greets and prompts only on a terminal; messages are indented and coloured there.

### Examples

| Folder | What |
| --- | --- |
| `examples/counter/` | `app.js` (with schemas), `app.ts` and `app.types.json` (typed), `node.js` (the protocol and objects from Node), `server.js` (a server of its own: REST, MCP and messages), `browser.js` with `page.html` (the web presenter) |
| `examples/shop/` | `app.js`: orders at `/`, detail scenes at `/orders/{number}` and `/customers/{number}`, with items, a desk, add, pay and ship on each order. Two seats by context (`{"seat": "clerk"}`). The browser page (`?as=clerk`) rereads for the desk's reply. |

Run them with the command, for example `node node/cli.ts examples/shop/app.js engage terminal`, or
`PORT=8790 node examples/shop/browser.js`.

## 6. The spec and the bindings

`spec.md` and `bindings/*.md` were brought up to date with the library on 5 December 2026: watch (6.8), scenes and
shape (6.9) as optional requests, the bindings as they are (`messages.md` new, `http.md` rewritten for `resources`,
`mcp.md` with HTTP and without the map's tools and the MCP App). Vili uses the protocol, so the spec must stay current:
any change to what travels (a request, an answer, a binding's form) goes into the spec in the same piece of work.
Spec 6.9 and the messages and HTTP binding documents describe address templates.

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
- **The showcase uses esbuild** to bundle the React entry points. pnpm may report its build script as skipped.
  Do not approve build scripts without the author.
- **`../libretto/examples/react/`** holds untracked `node_modules` and `dist` of a deleted example; it is the author's to
  delete.
