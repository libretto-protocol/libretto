# Handover: Libretto, bindings and transports

5 December 2026, fifth handover. For a fresh session. The session that wrote this started from the fourth handover (`git show 0a601c0:handover.md`) and settled most of the API with the author, step by step, on the branch `scenes`. You have none of its conversation. Read this note first; read other files only when a step needs them.

## 1. Start here

**Work in the worktree `libretto-scenes`, beside the `libretto` folder, on the branch `scenes`.** The `libretto` folder stays on `main`; do not work there. Node 26: `source ~/.nvm/nvm.sh && nvm use 26`.

**The author leads, one step at a time.** Do one step, show it (the code that matters, what you tried and what it gave), commit it, and wait. Never run several steps ahead. When the author asks a question, answer it; build only when asked, or when the author has said "if you have a clear design, just do it" for that topic.

**The next work is agreed: five steps, in this order** (section 4 has the detail):

1. Free the names: take the old layer out of the public API. **Done:** the old layer and its users are deleted (see section 2).
2. The server side of the new API: `serve(binding, transport)` and `handler(binding, http?)`, with the bindings `resources`, `messages`, `mcp` and the transports `stdio`, `http`; `libretto(scenes)` becomes async, with `close()`. **Done** (section 3).
3. Watching (live updates) in the protocol, `app.changed()`, and objects with `open(address)`, `$version`, `$subscribe`, and shared scenes. **Done** (section 3).
4. The client: `libretto(messages(), stdio([...]))` and `libretto(messages(), http(url))`, browser-safe for HTTP, with live objects over stdio; an SSH example. **Done** (section 3).
5. Later: a WebSocket or an event stream for live updates in browsers, `useScene` for React rebuilt, part reads.

Steps 1 to 4 are done. What comes next, and what waits, is in `ROADMAP.md`, the project's only list of work (no issue tracker). Show each step and wait.

**Tests wait entirely.** Do nothing about tests: do not write, update, run or delete any, until the author says so. They will be designed at the very end. Remind the author of this in each reply ("Still waiting for your word: the tests."). The author's global instructions also require a twelve-point case before any test is committed.

## 2. Where things stand

| What | Where | State |
| --- | --- | --- |
| `main` | the `libretto` folder | At `97580cc` (the first counter). Untouched since. |
| `scenes` | the worktree, its own `node_modules` | 29 commits on `main`, the last `fec378e`. Not pushed, not merged. |
| Pushing, merging | — | Only on the author's word. |
| The author's own files | `examples/counter/app-2.ts` (untracked), a `base: '/foo'` line in `examples/counter/standalone.js` (uncommitted) | The author's experiments. Leave them as they are; never commit them. When you change a file that holds their edit, commit your change without it and put their edit back. |
| Servers | — | None running. |

**Backward compatibility is not a concern.** The author said so: no care for Vili or old names; make it as clean as it can be. Vili (which reads `main` from the other folder) will be moved over later; do not message its session.

`pnpm typecheck` runs four projects. `tsconfig.json`, `node/tsconfig.json` and `site/tsconfig.json` pass. `test/tsconfig.json` fails (the tests still use the old API, and many import modules step 1 deleted). That is expected; do not fix it.

**Step 1 deleted, at the author's word,** the old layer and everything built on it: `src/` `server`, `reader`, `http` (its three helpers moved into `http-handler.ts`), `mcp-reader`, `plain`, `map`, `tools`, `session`, `text`, `terminal`, `conformance`, `view`, `difference`; `node/` `http`, `terminal`, `face-app`, `app-host`, and `startProgram` from `stdio.ts`; all of `web/` (the face); `examples/shop`, `examples/todo`, `examples/react` (prior art for `useScene`: `git show fec378e:examples/react/src/libretto.ts`); the site's showcase and API pages. `src/mcp.ts` lost its `map` and `face` options. The main entry exports the new API, the builders and the format's types; `apply`, `json`, `path`, `check`, `arguments` and `version` are subpaths only. `difference` and `view` were restored later as subpaths, unchanged, at Vili's request: they are the format's own tools (spec 5 and 6.6), not the old layer. The README, `bindings/*.md`, `open-questions.md`, the spec and the site's prose still describe the old layer: section 6.

## 3. What is built (the API as it is now)

The way in, `src/libretto.ts`, with `serve` in `node/index.ts` (which `@viliai/libretto` resolves to under Node); the bindings and `http` in `src/bindings.ts`:

```js
import {libretto, resources, messages, mcp, http, stdio} from '@viliai/libretto'
import scenes from './app.js'            // an app module's default export is its list of scenes

const app = await libretto(scenes, {types})   // the protocol: read, act, check, scenes, shape()
app.toObjects()
app.handler(resources({swagger}), http({path}))     // (context, request) → [status, headers, body] | undefined
app.handler(mcp({name, version, origins}), http({path}))
app.handler(messages())                              // (context, message, peer?) → answer | undefined
await app.serve(messages() | mcp(…), stdio({context}))          // Node; {close(), closed}
await app.serve(any binding, http({port | socket, host, path, context: request => …}))   // {url, swagger?, close(), closed}
await app.close()                                    // closes what it serves
```

- **Types:** `http({path})` is a mount (for `handler`); with `port` or `socket` it is a listener and needs `context`. `serve(resources(), stdio(…))` and a listener without a context are type errors. An app's `Context` is `any` (scenes are not generic), so a wrong context's type is not caught.
- **MCP over HTTP:** POST only (405), a notification 202, a body that is not JSON 400, and a request with an `Origin` header not in `mcp({origins})` 403. `origins` is an MCP option, not a transport's: the author decided so, over `http({origins})`, so that same-origin browser clients of `messages` (step 4) need no list.
- **Mounting two bindings under one server:** ask the MCP handler first where its path lies under the scenes' (as the preview does): `resources` takes a `POST` under a scene's address as an action.
- **Gone from the public API:** `toHTTPHandler`, `toMCPHandler`, `toMessageHandler` and the `to…Server` methods; the internals are `resourcesHandler` (`src/resources.ts`, formerly `http-handler.ts`), `messagesHandler`, `mcpBinding`.
- **The preview** combines handlers under its own server and swaps them on reload; over stdio it keeps `serveStdio` with a forwarding handler.
- **The counter:** `mcp.js` is new (MCP over stdio as Ada).

**Watching (step 3):**
- **The protocol:** `watch(context, {address}, watcher) → Promise<stop>` tells the watcher the scene at once (before it resolves) and each time its version moves; `changed()` rereads every watch; `close()` stops them all. A taken act rereads every watch before it answers, so its notices go out before its answer. Rereads run one after another. A scene that is not there is told once and not watched.
- **Messages:** `{"id": 6, "watch": {"address": …}}` answers the scene under its `id`, then sends `{"watch": 6, "version", "tree"}` unasked; `{"id": 7, "unwatch": {"watch": 6}}` → `{"id": 7, "stopped": true}`. A watch needs an `id` and a connection: `Peer` gained `send` and `closed`; stdio gives them, HTTP does not, so a watch over HTTP is refused. Watches end with the connection. MCP does not watch.
- **Objects:** an open scene watches itself; `$open(address, context)` (with `$`, like `$protocol`, so no scene's name is taken: the author chose it over `open`), `$version`, `$subscribe(callback) → off`, `$close()`. One address and context share one counted object; contexts match by JSON, or by identity where they have none. `$refresh` is gone.
- **Not done:** the spec's section 6 does not define `watch` yet.

**A protocol of someone's own** (`src/watched.ts`, at Vili's request: Vili answers read, act and check itself, with seats, `since`, held reads and `stale`): `await libretto(protocol)` takes any object with `read`, `act` and `check` (`ProtocolOf<Context>`); `watch`, `changed`, `scenes`, `shape` and `close` may be left out. Without `watch`, watches are kept on this side: read at once, again after every taken act through the app and on `changed()` (the HTTP client uses the same code). Every binding passes requests through untouched: MCP's read tool forwards `since`, `wait`, `settled`, `part` and `last`. `serve`, `handler` and `toObjects` work over it, so Vili needs no `serveStdio` of its own.

**The presenter** (`web/`, `@viliai/libretto/web`, its own type-check `web/tsconfig.json` with the DOM; written from scratch to a design the author agreed, shaped by Vili's needs):
- **The core, `present(element, tree, {act, open, href, renderers, root})`** draws a given tree and knows no connection: `update(changes)` applies a difference, `replace(tree)` a whole one. Without `act` it is read-only (what Vili's Agent views need). Kinds and named parts: value, group (`dl`), list (`ul`, rows keyed by `id`), action (a button, or a form from its input schema: string, number, integer, boolean, enum), link (`a`), `talk` (lines with speaker, `writing`/`said`/`failed`/`cut` and `reason`, `own`, `only`, `ai`; `say`, `cards`, `open`, `error`), `card`, `field` (bound to `set`), `image`. `off` shown and disabled; a refusal's sentence and `issues` shown until taken. Every element has `data-kind`.
- **Patching in place:** each update draws anew and patches the element: kept elements keep typed values and focus. So nothing holds stale listeners, the face listens on its element only: `data-act`, `data-set`, `data-to`, which custom renderers use too.
- **Renderers** by kind or part name, with `at.draw` (a child) and `at.base` (this node the usual way); `root` for the whole tree.
- **`mount(element, app, context, {renderers, scenes})`** watches the hash's address (`#/increment`), takes actions through the app, and calls `app.changed()` when the page is seen again (focus, visibility): over HTTP what others change shows then. Checking as one types is not done (a submit is checked once, by the act).
- **`web/libretto.css`**, keyed on `data-kind` alone.
- **The counter:** `examples/counter/browser.js` serves `page.html`, the library's `src/` and `web/` modules with their types stripped (no bundler), and messages at `/messages`; `?as=Ada` is sent as `authorization`. Tried in the built-in browser: home, a link, a refused step with its issue beside the field (typed value kept), a taken step, reset; a sample tree with every named part, read-only, updated by a difference in place; another user's change shown on focus.

**The terminal presenter** (`terminal/`, `@viliai/libretto/terminal`, platform-free; `node/terminal.ts` gives it a real terminal; `libretto <target> engage terminal`): the author asked for the terminal as it was, in the form of the unmerged branch `serve-and-mount` (decision 21): each action printed where the tree has it as the `/` command that takes it, a row's on the row's line with its number; links with their command; a talk drawn as lines by speaker (`[AI]`, `You>`, failed or cut with the reason) with `/desk.say`; a card with its answers. `terminal/text.ts` is that branch's `src/terminal.ts` (minus the MCP questions, `params` and `busy`) with the talk and card presenters folded in (`partPresenters`). `terminal/session.ts` holds a scene by `app.watch`, prints the page whole on opening and then only the blocks that changed, and handles `/` commands and `:open`, `:back`, `:redraw`, `:help`, `:quit`; presenters for a scene by address or a part by name (`TerminalLook`). Tried piped and on a pseudo-terminal, on the counter (local, and over stdio as messages) and on a scratch app with rows and a talk.

**The shop** (`examples/shop/`, rebuilt on scenes, as the author remembered it from the old site): `app.js` has the order at `/` (customer link, order, items each removable, the desk's talk, add an item, pay, ship) and the customer at `/customer`, since addresses with values (`/orders/42`) wait for address parameters. The context says the seat, `{"seat": "clerk"}`, the reader otherwise; an action that is not a seat's is shown off with why. The desk's reply is written word by word by a timer after `say` answers, through `changed`, the second argument every action handler is now given (`ActionTools`, `{changed}`: every watched scene read again). `browser.js` and `page.html` are the counter's with `?as=clerk`; the page calls `app.changed()` once a second, since HTTP cannot tell it of the reply's words. Tried in the terminal and in the built-in browser.

**Presenters, since:** the terminal says a list's row actions once, under the list (`For any row, by its number or id:`), with rows that do not have one or where it is off; a command's block is named by its command. The web presenter draws plain rows (objects of values and actions) as a table, a column per key without `id`, the row's actions in its last cell; `at.draw` takes a list of steps.

**The client (step 4):**
- **`await libretto(messages(), http(url, {headers: context => ({…})}))`** (`src/remote.ts`, in the browser entry; `fetch` from `globalThis`). The scene list is read when connecting, and it and the shapes are asked with no headers. A watch is kept on the client: its scene is read again after each action taken through this app, and on `changed()`; what others change over HTTP waits for step 5.
- **`await libretto(messages(), stdio(['node', 'server.js']))`** (Node, `stdioConnection` in `node/stdio.ts`): the program is spawned, never through a shell; its error stream is this process's; `close()` ends its input and waits for it to exit. A program that cannot start, or ends, rejects every waiting call. Watches are the server's (`{"watch": id}` notices), so objects are live. The remote is a `Libretto<void>`: objects open as `home()`.
- **Either remote is a whole app:** `toObjects()`, `handler()` and, under Node, `serve()` work on it, so an app can be served on again.
- **Only `messages()` is a client binding:** `resources` cannot list scenes, and MCP was not asked for.
- **The counter:** `messages.js` (messages on stdio, as Ada), `client.js` (starts it; shows an update the server sent), `http-client.js` (to `server.js`, which now also serves messages at `/messages`), `ssh.js` (`HOST`; not run here: no SSH server on this machine).
- **Not tried in a browser:** the entry bundles for one with esbuild, with nothing of Node's.

**Scenes** (`src/scenes.ts`):
- `scene(name, handler, {address, context, inputs})`. Not generic on purpose: a generic call made two scenes that link to each other need a type annotation in TypeScript.
- The handler takes the context and returns a tree.
- The address is `/` plus the name. The scene named `home` is at `/`; an app with no `home` has nothing at `/`.
- `context` is the JSON Schema of what the handler is given.

**Trees** (`src/build.ts`):
- **Values:** plain values, or `state(value, {title, description, …JSON Schema})`. Only the value is written; the schema goes into the shape.
- **Actions:** `action(fn, {title, description, input, output, effect, off})`, the handler first.
- **Links:** `link(sceneOrAddress, {title, description})`. Spec 7.5 now defines both members.
- **Short forms:** a function is an action, and a scene is a link to it.
- **A short-form function with a parameter** is an action whose input comes from the scene's `inputs`, from the generator, or from its own defaults.

**The protocol** (`protocolOf` in `src/scenes.ts`):
- **Stateless:** a version is a hash of the tree, a read always gives the whole tree at once, and nothing is held.
- **Act and check** judge alike: `stale`, `gone`, `off`, `invalid`.
- **`scenes`** lists names and addresses; **`shape()`** gives each scene's shape.

**Shapes** (`src/shape.ts`):
- **How it's found:** a scene's handler is run once on an example of its context, built from the context's schema with two rows in every list. A value passed through from the context takes the context's schema (each example leaf has a unique value).
- **Every later tree is held to the shape.** A member is always the same kind; `null` stands for "not there now". A tree that breaks this throws. Inside a row or a named part, a member may be absent, and one the example run never saw (a list empty then, a talk line's `own`) is taken and its kind learned and held from then on; a scene's own members stay strict. In the published schema, rows and a named part's members are not `required` (only `$`). A named part keeps the kind `part` in the skeleton (it used to be overwritten as `group`).
- **Without a schema:** a handler with no parameter, or whose destructured properties all have defaults, needs none.
- **`toOpenAPI(shapes, {title, version, base})`.**

**Defaults read at run time** (`src/defaults.ts`): a function's own text (`fn.toString()`) gives its destructured properties and literal defaults. A property with a default is optional, with the default's type; one without is required, of unknown type.

**The generator** (`node/generator.ts`, `@viliai/libretto/generator`):
- **What it reads:** with TypeScript 6.0.3's checker (the package `typescript-6`; TypeScript 7 ships no JavaScript API), each scene's context schema and each action's input, from annotations or else defaults.
- **`typesOf(file)`** returns them; `libretto types app.ts --out app.types.json [--check]` writes or checks the file; `libretto(scenes, {types})` applies them.
- **The preview** runs it itself.

**The HTTP binding** (`src/resources.ts`, `resources()`):
- **Routes:** `GET /address` reads a scene. `POST /address/action/path` takes an action; the body is its input, or nothing. A row's step is its `id`.
- **Headers:** `If-Match` carries the version acted on; `Libretto-Request: check` asks instead of acting.
- **Precedence:** the deeper scene's address wins over an action's path.
- **Outside the app:** answers `undefined` for paths that are not the app's, and for anything but `POST` below a scene.
- **The transport's `path`** mounts it. Links and `moved` are written with it.
- **`swagger: true`** serves `/.libretto/openapi.json` and Swagger UI at `/.libretto/api`; the handler's `swagger`, `openapi` and `document()` say where and what.
- **`swaggerUI(documentPath)`** is a page for any document.

**The rest:**
- **Messages** (`src/messages.ts`): `{id?, read|act|check|scenes|shape: {...}}` → the protocol's answer with the `id`.
- **MCP** (`src/mcp.ts`, `mcpBinding`): four tools; its read tool still describes `since`, `wait`, `part` and `last`, which the new protocol does not honour.
- **Objects** (`src/objects.ts`): `toObjects(protocol)` gives a function per scene name, and `$protocol`. An open scene holds values, actions and links as functions, `action.check(input)`, and `$refresh()`. After each of its own actions it reads itself again and updates in place, rows matched by `id`. Its actions carry no `at`, so they are never stale.

**The command** (`node/cli.ts`, `libretto` in `package.json`'s `bin`; `libretto help` is its documentation, wrapped at 66 columns):
- **`libretto <target> [engage [objects|protocol|messages]]`** and **`libretto <target> serve <target>...`**; `libretto types` as before. `preview` is gone.
- **A target** is an app module, or a binding (`messages`, `resources`, `mcp`) and a transport: `http://host:port/path`, `http+unix://%2Fa.sock/path` (Python's `requests-unixsocket` form, chosen by the author), `stdio://cmd args/` (the first word ending in `/` ends the command and loses that `/`; optional at the end), or `stdio://` alone, this process's own. Only `messages` reaches an app.
- **Engage** opens with a short greeting and the scenes, one a line, and a prompt `o> `, `p> ` or `m> `, only on a terminal; piped messages get bare answers, one a line; on a terminal they are indented and coloured (keys blue, strings green, numbers yellow, `true`/`false`/`null` magenta; plain where `NO_COLOR` is set or the terminal takes no colours). `--context` is bound once: `await app.home()`.
- **Serve** takes several targets; those on one port or socket share one server, the longest path asked first. Everything for a person goes to the error stream. Signals close the servers (a socket's file goes too).
- **Options:** `--context` (JSON, `{}` if not given; or a module whose default export is the context or a function of each HTTP request making it, called once with no request for engaging and stdio), `--header` (for reaching over HTTP), `--limit` (bytes of a request's body, 1048576), `--swagger` (off unless given; refused without `resources`), `--watch` (an app module only), `--name` and `--version` for mcp (its folder's name and `0`, printed when serving).
- **Fit for real apps:** the library's `serve` and the command listen with one server (`node/http-server.ts`): 413 over the limit (`http({limit})` in the library), 500 as "The server failed." with the stack on the error stream, 404 where no handler answers. A served socket's URL is printed as `http+unix://`. A context function refuses a request by throwing `refuse(status, sentence, headers?)` (`HTTPRefusal`, 400 to 599, recognised by a `Symbol.for` brand): answered with that status, its headers and a problem document, before any handler, and not written to the error stream; with no request (engaging, stdio) it stops the command with its sentence. TLS is a reverse proxy's. `--live` was dropped: objects always watch, at the cost of one reread per open object after each action.
- **The library gained `socketOf`,** and `libretto(messages(), http('http+unix://…'))` under Node, over Node's own HTTP client.
- **`libretto help` ends with every binding and transport** as a matrix, `http://` and `http+unix://` in one column and both ends of stdio in another (the author agreed the fold); an app module is not in it, having no transport. It says any HTTP or MCP client reaches what is served: the command will not grow clients of its own for `resources` or `mcp`, nor bridge to existing ones.
- **The `counter` MCP server** that the author had configured was removed at their word; they will add it again if needed, as `node/cli.ts examples/counter/app.js serve mcp stdio://`.

**The counter** (`examples/counter/`):

| File | What it is |
| --- | --- |
| `app.js` | JavaScript, with JSON Schemas: `home`, `increment`, `decrement`, `unauthorized` |
| `app.ts` | Typed, no schemas: defaults and annotations, `home` with a titled link |
| `app.types.json` | Generated from `app.ts` |
| `node.js` | The protocol and objects from Node |
| `server.js` | A server of its own with the counter's resources under `/libretto`, MCP at `/mcp` and messages at `/messages` |

The rest (a standalone server, MCP or messages on stdio, the stdio, HTTP and SSH clients) is the command's one-liners now, and was deleted.

Every example server takes `PORT` and prints where it listens.

## 4. The plan in detail

These were settled with the author, with an independent review (Opus, extra-high effort) whose points are folded in below.

**The idea.** A *binding* is how the protocol's requests are written: the protocol as calls, objects, JSON messages, the HTTP binding (`resources`), MCP. A *transport* carries them: a function call, stdio, an HTTP server, later a WebSocket. Today every name mixes the two. Message bindings (`messages`, `mcp`) fit any transport that carries JSON. `resources` needs HTTP's own shape (a method, a path, a status) and rides only `http`. The types should make `serve(resources(), stdio(…))` an error. `toObjects()` stays a method: it serves nothing, it is a program's own view of a protocol, local or remote. Swagger and OpenAPI belong to `resources`.

**The names, decided.**
- **`libretto(…)` connects to an app,** local or remote. It is always async and always has `close()`. The author weighed the cost of an `await` for a local app and accepted it, for one shape everywhere and because `close()` will stop live updates.
- **`resources`** is the HTTP binding. "Resource" is HTTP's own word (RFC 9110), not REST's. It is not called REST, because only the app could make its paths REST.
- **The rest:** `serve`, `handler`, `messages`, `mcp`, `stdio`, `http`, `toObjects` (no change).
- **No URL shorthand** (`libretto('http://…')`): it hides the binding.

**Step 1: free the names.**
- **What leaves the public API entirely:** the old layer, meaning `serve` and its simple server (`src/server.ts`), the old HTTP binding `http`/`httpSeated` (`src/http.ts`, `node/http.ts`'s `handler`), `mcpSeated`, `Reader`, `Session`, `plain`, `map`, `tools`. Keep, inside, what the new code uses: `src/mcp.ts` is what `toMCPHandler` wraps; `problem`, `tagOf` and `versionOfTag` from `src/http.ts` are used by `src/http-handler.ts`.
- **What still uses the old layer, outside the tests:** `examples/shop/*`, `examples/todo/server.ts`, `site/showcase.ts`, `site/api.ts`, `examples/react/src/libretto.ts`, `web/*` (the face reads over the old binding), `node/terminal.ts`, `node/site.ts`, `node/face-app.ts`, `node/app-host.ts`.
- **Your choice, and the author's:** move each to subpath imports, or set it aside to be rebuilt. The shop is to be rebuilt from the counter anyway. Show the author what you propose to drop before dropping it.
- **Done looks like:** the main entry exports only the new API and the builders; the three type-checks that pass today still pass.

**Step 2: the server side.**

```js
const app = await libretto(scenes)
const who = request => ({userName: request.headers.authorization ?? 'stranger'})

await app.serve(messages(), stdio({context: {userName: 'Ada'}}))
await app.serve(mcp({name: 'counter', version: '1'}), stdio({context: {userName: 'Ada'}}))
await app.serve(mcp({name: 'counter', version: '1'}), http({port: 8791, path: '/mcp', context: who}))
await app.serve(messages(), http({port: 8792, path: '/messages', context: who}))
const {url} = await app.serve(resources({swagger: true}), http({port: 8790, context: who}))

// Embedding in a server of one's own: no place to listen, no context.
const scenesAt = app.handler(resources({swagger: true}), http({path: '/libretto'}))
const mcpAt = app.handler(mcp({name: 'counter', version: '1'}), http({path: '/mcp'}))
const answer = app.handler(messages())                 // (context, message) → answer
// in the server: await scenesAt(context, request) ?? await mcpAt(context, request)
await app.close()
```

- **`serve` needs a place to listen and a context; `handler` takes neither,** because the server listens and passes the context on each call.
- **`serve` resolves once serving,** and gives `{url?, close(), closed}`. One lifetime for every transport; today the HTTP and stdio servers differ.
- **The path belongs to the transport:** `http({path})` replaces `base`. `resources` still writes its links under that path.
- **The context is given on the transport:** a value on `stdio`; on `http`, a function of the plain `HTTPRequest` (not Node's `IncomingMessage`), so the same function serves embedding too.
- **What a transport carries for a message binding is `(context, message, peer?) → Promise<answer or nothing>`.** A notification has no answer; answers may come out of order (the stdio reader answers concurrently, so a `messages` request without an `id` cannot be matched); MCP over stdio needs `peer` to ask older clients a question.
- **MCP's HTTP rules** (POST only, 202 for a notification, a parse-error answer, today in `src/http-handler.ts`) move to `mcp` over `http`. Add the `Origin` check that MCP's spec requires against DNS rebinding.
- **Overloads** pair each kind of binding with the transports it can ride. `mcp()` and `stdio()` infer the app's `Context`. `McpOptions.version` is required: show it in examples.
- **Node and the browser:** `stdio` and `http`'s server half exist only in `node/index.ts`; nothing under `src/` imports `node:*`. The client half of `http` (step 4) is in both entries.
- **The preview** keeps its HTTP doors by combining handlers with `??`. On reload it swaps handlers under a running transport; for stdio, give `serve` a protocol that forwards to the current app (`scenes` as a getter), or keep the internal `serveStdio`.
- **Move the counter's examples over;** keep them short, within 80 columns, with `PORT` and the start-up lines.
- **The spec,** section 8, defines a binding as travelling "over one transport": reword it. The word "door" either retires or comes to mean a binding and a transport together.

**Step 3: watching, and objects for any address.**
- **The protocol gets a fourth request:** `watch(context, {address}, listener) → stop`. As a message, a watch answers the scene at once and then notices unasked (`{"watch": id, "version": …, "tree": …}`) until stopped.
- **After every act,** read each watched scene again (each with its own watcher's context) and send those whose version moved.
- **`app.changed()`** reads every watched scene again, for changes from outside: a timer, another process, a database.
- **The watches live with the app or the connection,** and end with `close()`.
- **Objects:**
  - An open scene watches itself and updates in place, unasked.
  - `open(address, context)` opens any address; it is needed for scenes with parameters and for apps that list few scenes. The named functions stay as a convenience from the scene list.
  - `$version` and `$subscribe(callback)` let frameworks follow a scene (React's `useSyncExternalStore`).
  - Two users of one address and context share one open scene, counted; it closes with its last user.

**Step 4: the client.**
- **`await libretto(messages(), stdio(['node', 'server.js']))`:** the command as a list, never split from a string.
- **`await libretto(messages(), http('http://host/libretto/messages', {headers: context => ({…})}))`:** the client half of `http`, on `fetch`, in the browser entry too. In a browser, cookies go with same-origin requests on their own.
- **The scene list is read when connecting,** one message, so the named functions and Tab work. `$open(address)` works regardless.
- **Over stdio** a remote has no context per call: the server's process has one.
- **Objects come only over `messages`,** since only `messages` can list `scenes` and `shape`.
- **Over stdio the server can speak first,** so live objects work there in this step.
- **The SSH example:** `libretto(messages(), stdio(['ssh', 'host', 'libretto', 'preview', 'messages', 'app.ts']))`. It gives encryption, login with existing keys and no open port, for no code of ours.

**Step 5, later:** a WebSocket (Node has the client built in, not the server: a library such as `ws`, or framing by hand) or an event stream beside `POST`, for live updates in browsers; `useScene` rebuilt on the new client (prior art: `examples/react`); reads of one part (`part`) and of a long list's last rows (`last`), which the spec has and the new protocol does not honour.

## 5. The author's preferences (sharpened in this session)

- **One step at a time;** show, commit, wait. Do not take decisions the author is weighing; bring a pick, a runner-up and a short trade-off table.
- **Minimal, elegant API; no hidden defaults;** what draws or carries something is always named.
- **Examples:**
  - **Form:** JavaScript (one typed `.ts` twin where types are the point), no comments beyond a header, within 80 columns.
  - **Style:** the author's own `const` chains, as in the counter.
  - **Ports:** every server takes `PORT` with a default, prints where it listens on start, and fails visibly.
  - **No argument parsing.**
- **Verify before claiming;** say what was not verified. Stop every server you start, by its process ID; never `pkill` a pattern that can match the author's processes or your own shell.
- **Commits:** after each piece of work. Never push.
- **Files:** everything in English; nothing about the author in any file.

## 6. Open, for later

- **Address parameters** (`/orders/{number}`), and a `load` that brings per-request data (the order) into the context.
- **An integer type for TypeScript inputs:** `number` lets `1.5` pass.
- **The generator on TypeScript 7's own API,** once one exists.
- **Choosing HTTP methods per action** (`DELETE` for `effect: 'destroy'`), which only the app could make REST.
- **The client side's presenter and page:** the web face and terminal presenter still read over the old binding. The fourth handover's question about a server's `page` option comes back here.
- **Rebuilding the shop** from the counter; updating the site, the README, the bindings and the spec for everything above (they still name the deleted layer, and link the deleted showcase).
