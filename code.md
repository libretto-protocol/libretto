# The code

What this is: what is built in Libretto's library, its command, its showcase and its examples, how it stands with
Vili, and how the spec and the bindings keep up with it. Open work is not here: it is the issues in
`/home/gwn/proj/libretto/issues`.

## Checks and the showcase

- **Node 26:** `source ~/.nvm/nvm.sh && nvm use 26`. Dependencies are installed (`pnpm install`).
- **Checks:** there are six TypeScript projects. `tsconfig.json`, `node/tsconfig.json`, `site/tsconfig.json`,
  `web/tsconfig.json` and `react/tsconfig.json` pass; `test/tsconfig.json` fails, because the tests still use the API
  that was deleted. That is expected: do not fix it (`AGENTS.md`, tests). `pnpm typecheck` joins them with `&&` and so
  stops at the test project: check the other five one by one, `npx tsc -p <project>`.
- **The showcase** (`node node/site.ts`): Counter, Simple Shop and Email Client share live state across the Humans,
  SysAdmins, Programs and Models doors. The header is Libretto · Showcase · SDK · Spec. Humans shows the generated
  web app, server-rendered HTML and a custom React app (Counter and Shop). SysAdmins has the TUI and CLI. Programs
  has the Messages, Protocol and Objects shells and the REST explorer with Swagger. Models has an inline MCP
  explorer, the MCP App (the page drawn when a model calls `show`, in a stand-in host frame written in
  `site/showcase-mcp-app.ts`), native WebMCP and a localhost-only link that starts the official npm MCP Inspector,
  owned by the showcase process; Inspector 2.18.0 draws the MCP App in its Apps tab. The code modal shows each app's `app.ts`, its `presenter.jsx` and `examples/server.js` on port 8080, with short
  client targets. Keep that contract. Run `pnpm build:site` (`node node/build-site.ts`) to bundle the static site and
  in-browser showcase into `docs/` for GitHub Pages.
- **Composer and mail:** decisions 31 and 33 are implemented. The line-oriented CLI accepts named arguments in a
  focused conversation. Multiline conversations in the TUI and browser use Enter for paragraphs and have an explicit submit control.
  Mail marks the current folder and thread independently with `sidebar.current` (spec 7.6). Run
  `node node/cli.ts examples/mail/app.ts engage tui` for the terminal, or
  `node examples/server.js examples/mail/app.ts` for its server-rendered HTML at `/html`.
- **Website copy:** the homepage, the SDK page, the showcase and the README describe the library as it is (checked
  8 December 2026).

## Vili

Vili is the other project in `/home/gwn/proj/vili/vili`, the reason Libretto exists. It does not use Libretto's tools
much, but it uses Libretto's protocol: its own server implements read, act and check, with seats, `since`, held reads
(`wait`, `settled`) and `stale`. It links to the `../libretto` folder (`"libretto": "link:../../../libretto"`), so
what is on `main` is what Vili builds against.

- **Following:** a watch kept on this side follows its scene with held reads, so Vili's `vili drive` (which serves
  its protocol through `app.serve('stdio', 'messages')` and has no watch of its own) tells what changes after an act,
  such as a guide's reply. It is in `main`; its report is
  `/home/gwn/proj/vili/coordination/report-libretto-follow.md`.
- **Vili's read and its `signal`:** the drive's own watch follows Vili's protocol with a held read out. Where Vili does
  not give that read up when it is withdrawn (`packages/core/src/seat-session.ts`; vili#1463), `vili drive` can stay
  up for the rest of the read's 30 seconds after its input ends.
- **What Vili asked for, and got:** `difference` and `view` as subpaths; `libretto(protocol)` over a protocol it
  implements; the web presenter as a component that draws a given tree and takes differences. It needs neither live
  updates over HTTP nor WebSockets.
- **Messages** (decision 50): a conversation's `lines` is `messages`, a path step `$lines` is `$messages`, and `say`'s
  argument `line` is `text`, in `main` here and in Vili's code.
- **Talking to Vili:** an earlier session messaged Vili's agent session directly. This session cannot. Where Vili's
  needs matter to a decision, ask the author, who relays. Do not change anything under `../vili`.

## Address parameters

The shop has a list of orders at `/`, orders at `/orders/{number}` and customers at `/customers/{number}`.
A scene handler takes `(context, params)` and can return `refused(sentence, 'gone' | 'forbidden')`, or `busy(tree)` while work it knows of is under way (decision 38).
`scene()` takes `address`, the parameter schemas in `params`, and optional representative `shapeParams`.
The library takes string parameters and safe decimal integers. Query matching and multi-segment parameters are out
of this step. The decisions are in `decisions.md` (24).

`link(scene, {params})`, `objects.order(context, {number: 42})` and the command's `app.order({number: 42})`
all form a concrete address. `scenes` and `shape` publish templates and parameter schemas. HTTP chooses a scene by
its longest matching prefix and gives literals priority at equal depth. OpenAPI includes both the scene's parameters
and any row ID in an action's path.

## What is built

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
fetchHandler(handlers, {context, limit})   // @viliai/libretto/fetch: (Request) → Promise<Response>
```

- **Types:** `http({path})` is a mount (for `handler`); with `port` or `socket` it listens and needs `context`.
  `serve('stdio', 'rest')` is a type error. Scenes are not generic, so an app's `Context` is `any`.
- **A protocol of one's own:** any object with `read`, `act` and `check`; `watch`, `changed`, `scenes`, `shape` and
  `close` may be left out. Without `watch`, watches are kept on this side (`src/watched.ts`): each watched scene is
  followed with held reads, `since` and `wait: 30`, sent again as each is answered and at most once a second where
  the server holds none (`src/follow.ts`), and read again after each act taken through the app and on `changed()`.
  The HTTP client, and a stdio server that answers `watch` with `error`, use the same code (`src/remote.ts`). Every
  binding passes requests through untouched; over stdio, a read held for a change (`wait` without `settled`) is
  answered at once when the input ends, and a read with `settled` is held as ever.
- **Withdrawing a read:** `read(context, request, signal?)` takes an `AbortSignal`. Once it aborts, a held read is
  given up, its time no longer kept, and rejects with the signal's reason. The scenes' protocol honours it, the
  remote one stops waiting (over HTTP it ends the request), and a protocol of one's own should: the following
  withdraws its read when it stops, and the stdio server the read it answers early, so neither leaves a read held to
  its end. `watch(context, request, watcher, failed?)`: where the watch is kept by following, `failed` is told when
  a read fails or the watcher throws, once until a read succeeds; the terminal and the TUI say it.
- **`close()` stops the following.** A watch kept on this side (a `libretto(protocol)` with no `watch`, or
  `libretto(url)`, objects included) keeps a held read out for as long as it lasts, so a program that embeds one
  stops its watches or calls `close()` when it is done, or its process stays up.
- **A remote app is a whole app:** objects, handlers and `serve` work on it, so it can be served on again. Only
  `messages()` reaches an app; `http+unix://` URLs work under Node through Node's own HTTP client.
- **The library's own HTTP server** (`node/http-server.ts`), used by `serve` and the command: 413 over the body limit
  (1 MB unless given), 404 where no handler answers, 500 as "The server failed." with the stack on the error stream.
  A context function refuses a request by throwing `refuse(status, sentence, headers?)` (`HTTPRefusal`): that status,
  its headers and a problem document, before any handler.

### Scenes and trees

- **`scene(name, handler, {address, context, inputs})`** (`src/scenes.ts`): the handler takes the context and returns
  a tree. The address is `/` plus the name; the scene named `home` is at `/`.
- **Trees** (`src/build.ts`): every node is written in one form, whatever it says (spec 3, 4.1; decision 42): a value
  `{"$": "value", "value"}`, a group `{"$": "group", "members"}`, a list `{"$": "list", "items"}`, the top a group,
  a row a group with its own `id`. A handler gives plain values, objects and arrays (in a list, an object's string
  `id` is the row's); `value(v, {title, description, format})`, `group(members, {title, description})` and
  `list(items, {title, description})` give one a title of its own; `data(json, {description})` hands JSON on as it is;
  `action(fn, {title, description, input, output, effect, off})`, the handler first; `link(sceneOrAddress, {title,
  description})`; `conversation`, `approval`, `field`, `image`, each with its own `title` and `description`.
- **Paths** (spec 3.8; `src/apply.ts` `stepInto`, `src/path.ts` `children`): a path names nodes, never `members` or
  `items`: `["order", "pay"]`, `["items", "b7", "remove"]`; a step that starts with `$` names a field the protocol
  defines, `["order", "total", "$value"]`, `["desk", "$say"]`. No key and no `id` starts with `$`; nothing is escaped.
  The command line types a part's own member without its `$` (`/note.set`).
  A function is an action and a scene a link, as short forms. A short-form function with a parameter takes its input
  from the scene's `inputs`, the generator, or its own defaults (`src/defaults.ts` reads `fn.toString()`).
- **An action's handler is given `{changed, go}`** beside its arguments (`ActionTools`): `changed` for what it goes on
  changing after it answers, as the shop's desk writing its reply word by word; `go(scene, params)` or `go(address)`
  takes the seat that acted elsewhere, and the act answers `moved` (spec 6.2) with no `changes`. The web mount moves
  the hash; the terminals and the HTML presenter already followed `moved`; `/react` and live objects hand it to the app.
- **The protocol** (`protocolOf`): stateless; a version is a hash of the tree; a read is whole, or an empty difference
  where `since` is the version now; a read held from the version now is answered with the changes from it. A read and
  an act honour `part` and `last` (spec 6.6, `src/view.ts`): the answer is a view with `part` and `cut`, a held read
  waits until its view changes, and an act with `at` is answered with the changes between two views. Act and check judge alike: `stale`, `gone`, `off`, `invalid`. `watch` tells a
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
  `moved` as 200; refusals as problem documents; a mount path from the transport; OpenAPI under `/.libretto/`, alongside Swagger UI when `swagger: true`. It reaches listed scenes and their templates, with their query parameters (decision 39).
- **`html`** (`node/html.ts`, `bindings/html.md`): scene GET, native form POST with the version and action path, and
  a 303 to the next read. `html({presenter: htmlPresenter, scenes})` is always given its presenter by name; `scenes` (the CLI's `--scenes`) draws whole scenes by name.
- **`mcp`** (`src/mcp.ts`, `bindings/mcp.md`): four tools (`read`, `act`, `destroy`, `check`), questions to the person
  through `asking`; over HTTP POST only, 202, 400, 405, and the `Origin` rule (`origins`). With `page` (one HTML
  document), a fifth tool `show` and the resource `ui://libretto/scene`: the MCP App (section 7c). The page's script is
  `mountMcpApp` (`web/mcp-app.ts`), which reaches the server only through the host's `tools/call` and follows the
  scene with held reads; `mcpPage(file)` (`node/mcp-page.ts`, loading esbuild only when called) bundles a module such as
  `examples/clients/mcp-app.js` into it, as the showcase, `examples/server.js` and the command's `--page` do.

### Presenters

- **Web** (`web/`, `@viliai/libretto/web`, its own type-check with the DOM): `present(element, tree, {act, open, href,
  presenter, root})` draws a given tree with the `webPresenter` it is given by name, read-only without `act`; `update(changes)`, `replace(tree)`. Values, groups
  (`dl`), lists (`ul`; plain rows as a table with their actions in the last cell), actions (buttons, or forms from
  their input schema), links, `conversation`, `approval`, `field`, `image`; `off` and refusals with `issues` shown. A form is sent on its button and on Enter,
  never through its own `submit`, which a frame sandboxed without forms never fires. It patches its
  element in place and listens on it alone (`data-act`, `data-set`, `data-to`). `mount(element, app, context,
  {presenter, scenes, webmcp})` follows the hash and rereads on focus; with `webmcp: true` it offers the scene to an
  agent as tools (bindings/webmcp.md). `web/libretto.css` keys on `data-kind`.
- **TUI** (`terminal/tui.ts`, `node/tui.ts`, `libretto <target> engage tui`): action fields sit beside their button. Tab visits each control, arrows or `hjkl` navigate, Enter edits or activates, and `H` opens help. Scenes with sidebars put H Help in the bottom-left corner of the sidebar layout and show status below the address. Each action keeps its values for the session. Destructive actions ask for confirmation. A scene with no watch is followed with held reads; typing survives changes to other parts of the scene. Conversations render in scene order. A conversation at the end of a region fills its remaining rows regardless of focus. Its transcript scrolls above the composer. Tab reaches conversation actions and composer fields directly. Left and Right move along a horizontal bar. Ctrl+T and Ctrl+R cycle panes in either direction, including while editing. Digits select panes outside editing, and Ctrl+digit selects them where the terminal forwards the chord. Esc leaves typing. Scrolling up holds the reading position as replies arrive.
- **CLI** (`terminal/`, `@viliai/libretto/terminal`; `node/terminal.ts`; `libretto <target> engage cli`):
  each action printed where the tree has it as the `/` command that takes it; a list's row actions once under it,
  after a blank line, as `For any row, by its number or id:`; links with their command; each conversation with its `:t` command. `:t desk.value` opens the shop's desk, accepts plain messages and prints each completed message once. `:back` returns to the same scene. The session
  watches its scene, prints the page whole, then only the blocks that changed; `:open`, `:back`, `:redraw`, `:help`,
  `:quit`; drawn by the `cliPresenter` it is given (`TerminalLook`), and the TUI by `tuiPresenter`; `mountTerminal` takes one with its `mode` (decision 40).

### The command (`node/cli.ts`)

`libretto <target> [engage [objects|protocol|messages|tui|cli|terminal|mcp|rest|html]]`, `libretto <target> serve <target>...`, `libretto
types`, `libretto help`. A target is an app module, or a transport followed by an optional binding: `http://host:port/path`,
`http+unix://%2Fa.sock/path`, `stdio://cmd args/` (the first word ending in `/` ends the command), or `stdio://`, this
process's own. Serve targets on one port share a server, longest path first. Interactive input and output select the TUI by default. Pipes select the slash-command CLI. Explicit `engage terminal` remains an alias for `engage cli`. Options: `--context` (flat key=value pairs, JSON, or a module
whose default export is the context or a function of each request), `--header`, `--limit`, `--swagger`, `--scenes`, `--watch`,
`--name`, `--version`, `--page`, `--collapsed`. Engage greets and prompts only on a terminal; messages are indented and coloured there.

### Examples

| Folder | What |
| --- | --- |
| `examples/<app>/` | `app.ts` and `presenter.jsx` with its `presenter.css`, for `counter`, `shop` and `mail`. TypeScript only for short-form inputs; an input types cannot say is a whole JSON Schema (decision 36). |
| `examples/server.js` | Serves the app module it is given: `node examples/server.js examples/shop/app.ts`. |
| `examples/clients/` | One file per showcase door; its header is the terminal command. `examples/README.md` lists them. |

The showcase runs the apps and presenters from here, and its code panels and code modal show these files: each
door's command is its client file's header. An edit here is an edit to the website.

## The spec and the bindings

`spec.md` and `bindings/*.md` were brought up to date with the library on 5 December 2026: watch (6.8), scenes and
shape (6.9) as optional requests, the bindings as they are (`messages.md` new, `http.md` rewritten for `resources`,
`mcp.md` with HTTP and without the map's tools and the MCP App). Vili uses the protocol, so the spec must stay current:
any change to what travels (a request, an answer, a binding's form) goes into the spec in the same piece of work.
Spec 6.9 and the messages and HTTP binding documents describe address templates.

`decisions.md` decisions 17 to 22 describe the direction of the abandoned branch `serve-and-mount`, kept as
`git show 7a35bab`. The README and the SDK page were brought up to
date with the library on 8 December 2026.
