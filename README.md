# Libretto

A libretto is the words of an opera, apart from any staging of it.

Libretto is a protocol for apps. An app shows each of its screens as one tree of state and actions, and everyone who uses the app reads that same tree: a person through an interface drawn from it, a model, a program. What one of them can do, the others can do.

The design comes from Vili, a platform of apps, in whose engine it was worked out.

**Status: working draft, version 0.** Nothing is stable. A reference library, version 0.1.0, implements it, with three example apps: a counter, a shop and a mail client.

- [spec.md](spec.md): the data model, its JSON encoding, differences, the requests, and the parts that mean the same in every app.
- [open-questions.md](open-questions.md): what is decided, what was adopted, and what is left for a later version.
- [ROADMAP.md](ROADMAP.md): the work still to do, in order, and what waits.

- [bindings/messages.md](bindings/messages.md): the requests as JSON messages, over HTTP or a connection such as stdio.
- [bindings/http.md](bindings/http.md): REST, a scene's address as the resource, with an OpenAPI document.
- [bindings/html.md](bindings/html.md): server-rendered pages and forms that work without JavaScript.
- [bindings/mcp.md](bindings/mcp.md): the Model Context Protocol, so that a model reads a scene and acts in it, and the person sees it drawn in the conversation as an MCP App.
- [bindings/webmcp.md](bindings/webmcp.md): how a page that shows a scene offers its actions as tools to an agent in the browser.

The library is to be published as `@viliai/libretto` on npm, from [github.com/viliai/libretto](https://github.com/viliai/libretto). It is licensed under the [Apache License 2.0](LICENSE), the specification as well as the code. Not here yet: the publishing itself.

## The showcase

Choose Counter, Simple Shop, or Email Client to read its source and try its live clients. Each app keeps its state and activity log
until the site server stops. When hosting the showcase behind a proxy, set `SHOWCASE_ORIGIN` to its public origin
so the MCP explorer can reach the MCP binding from that page.
[Open the showcase on the local server](http://127.0.0.1:8788/site/showcase.html).

```bash
node node/site.ts
```

In the local showcase, **Open MCP Inspector** starts the official Inspector on an available loopback port and
opens a new tab connected to the selected app. The first launch may download the Inspector through npm.
The showcase stops its Inspector when it shuts down. Its Models tab also has the **MCP App** door: the page a host
draws when a model calls `show`, in a frame of a small stand-in host, and in Inspector's Apps tab.

The site has four pages: the homepage ([site/index.html](site/index.html)), the showcase, the SDK ([site/library.html](site/library.html)) and the specification with its bindings.

## The library

The library is TypeScript that Node 26 runs as it is, by stripping the types. Its core uses nothing of Node and nothing of a browser, so it runs in both and in a bare JavaScript engine, and it never makes code while it runs. [The SDK page](site/library.html) walks through it.

An app is a list of scenes. `libretto(scenes)` makes it an app that reads, acts, checks and watches, gives itself as objects, and serves every binding:

```js
import {libretto, scene} from '@viliai/libretto'

let count = 0
const home = scene('home', () => ({
    count,
    add: () => { count += 1 },
}))

const app = await libretto([home])
await app.serve(8080, 'mcp', {context: {}})
```

| Entry | What it holds |
| --- | --- |
| `@viliai/libretto` | `libretto`, `scene`, the tree's builders (`action`, `link`, `value`, `group`, `list`, `data`, `conversation`, `approval`, `field`, `image`, `sidebar`, and `part(name, members)` for a part named with a dot), `toObjects`, which opens scenes as live objects, the bindings (`messages`, `rest`, `mcp`, `http`); under Node also `html`, `htmlPresenter` and `stdio` |
| `@viliai/libretto/fetch` | `fetchHandler(handlers, {context, limit})`: an app's HTTP handlers as one function from a Web `Request` to a `Response`, for Next.js route handlers, Remix, Hono, Bun, Deno and Cloudflare Workers |
| `@viliai/libretto/web` | `mount`, `present` and `webPresenter`; `mountTerminal` with `tuiPresenter` and `cliPresenter`; and `web/libretto.css`, `web/terminal.css` |
| `@viliai/libretto/react` | `useScene` and `useObjectScene` |
| `@viliai/libretto/terminal` | `Session` and `Tui`, the command line and the keyboard terminal, with their presenters |
| `@viliai/libretto/generator` | `typesOf`: a scene's context and short-form inputs from its TypeScript (Node) |
| `@viliai/libretto/apply`, `/difference` | Applying and making a difference |
| `@viliai/libretto/json`, `/path`, `/check`, `/view` | Reading a tree by its keys, paths, the data model's check, a read of one part |
| `@viliai/libretto/build`, `/arguments`, `/version`, `/types` | The built form, checking arguments, versions, and the types |

Beside these, the entries also export:

| Export | What it is for |
| --- | --- |
| `part(name, members)` | A named part of one's own, its name holding a dot (spec 3.6); a face that does not know it draws its members as a group. |
| `toJson(built)`, `write(built)`, `fromJson(json)` | A built tree as the written form, as JSON text, and back; `fromJson` answers `{ok, value}` or a sentence that names the path. |
| `Action`, `Named`, `NodeWith` (types) | The kinds of node the builders make, for code that walks a built tree (`/build`); an app makes them with the builders only. |
| `toObjects(protocol)`, `Refused` | Each scene as a function that opens it as a live object, kept up to date; a refused read throws `Refused`, with its `code`. |
| `withTypes(scenes, types)` | Scenes given the types their code says, as `libretto types` writes them; a scene's own schemas win. |
| `refuse(status, sentence, headers?)`, `HTTPRefusal` | Thrown by a context function to refuse an HTTP request with that status, such as `401` with `www-authenticate`. |
| `toOpenAPI(shapes, options?)` | The OpenAPI document from the scenes' shapes, as `rest()` serves it; `rest({swagger: true})` adds a Swagger UI page. |
| `InputRequired`, `isInputRequired`, `Ask` | For an action that asks the person over MCP (bindings/mcp.md 7a): an engine that catches what an action throws lets `InputRequired` through. |
| `h(tag, attributes, ...children)` | The element maker the web presenter draws with, for a renderer of one's own (`/web`). |
| `mountTerminal(element, app, context, {address, mode, presenter, refreshInterval?})` | The terminal in a page: `mode` `tui` with `tuiPresenter` or `cli` with `cliPresenter`, reading again every `refreshInterval` ms where given (`/web`). |
| `useScene(app, context, address, {refreshInterval?})` | Reads again every `refreshInterval` ms while the page is visible, where given (`/react`). |

The `libretto` command reaches any app, a module, a URL or a program, and engages it or serves it: `libretto help` documents every option.

## Talking to the Order desk

Open Simple Shop in the showcase and choose **SysAdmins**. In the TUI, press `t` to focus the Desk, press Enter to edit, type your message and press Enter to send. The order puts its Desk in a right-hand sidebar. The scene takes 60% of the split and the Desk takes 40%. Your messages align right and replies align left, with speakers above their messages. The composer below the horizontal rule grows to three visible rows and keeps the caret in view. It stays at the bottom while you scroll with the arrows or Page Up and Page Down. If a reply arrives while you are reading older messages, a new-message indicator appears. Esc keeps your draft and leaves typing mode. Then `t` or `T` cycles forward or backward through the panes. Ctrl+T and Ctrl+R also work while editing when the terminal forwards them. Press a digit from 1 to 9 outside editing to focus that pane, or Ctrl+digit where available.

In the CLI, `:t` lists the conversations. Enter `:t desk.value` to see the conversation and send plain text at the conversation prompt. Each finished reply appears once above your current input. `:back` returns to the order. The default web presenter also shows the Desk beside the order. The HTML binding can finish a reply with JavaScript disabled.

## Examples, end to end

The [examples](examples) are the showcase's own files.

- [Counter](examples/counter/app.ts) has two scenes that change the same count.
- [Simple Shop](examples/shop/app.ts) has orders, customers and an order desk.
- [Email Client](examples/mail/app.ts) has folders, threads and drafts.

Serve one on port 8080, then reach it with any file in [examples/clients](examples/clients).

```bash
node examples/server.js examples/counter/app.ts
```

## The terminal presenters

Open the counter from a checkout, or connect to an app serving HTTP messages.

```sh
node node/cli.ts examples/counter/app.ts engage tui
libretto 8080 engage cli
```

With interactive input and output, `libretto <target>` opens the TUI. Tab and Shift+Tab visit each field, button and link in order. Up/Down or `k`/`j` move between rows. Left/Right or `h`/`l` move within a row. Enter edits the focused field or presses the focused button. While editing, Tab keeps the change and Esc cancels it. A button keeps focus after an action, and each action remembers its fields for the session. Press `H` for the widget and keyboard guide. In a choice field such as Product, press Enter and use the arrows to select a value. In text fields, the address prompt and the conversation composer, Ctrl+W deletes the previous word and Ctrl+U deletes back to the start of the line. Terminals that distinguish modified Backspace also support Ctrl+Backspace for a word and Ctrl+Shift+Backspace for the whole line. Press `o` to open an address and `q` to quit. An action marked `destroy` asks for confirmation. Over SSH, allocate a terminal with `ssh -t`.

Focus a group, list or list item heading and press Left or `h` to fold it, Right or `l` to unfold it, or Enter to toggle it. Page Up and Page Down scroll the focused pane. Headings start expanded. Use `libretto examples/shop/app.ts engage tui --collapsed` to start with every heading folded. The optional value can be `all`, `groups` or `lists` (also `group` or `list`). The scene root stays open.

A TUI array field with `uniqueItems: true` and a fixed list of item choices opens an inline checklist. Use Up/Down to move, Space to toggle, Enter to accept, or Esc to restore the previous selection. Other arrays use ordered input and can include repeated values when the schema permits them.

The CLI numbers each choice in the order shown. On the shop order, `/add name=1` selects Tea, 250 g. For an argument with multiple choices, enter comma-separated numbers such as `products=1,3`.

Piping commands selects the CLI. You can also choose it with `engage cli` or `engage terminal`. Type `:help` for the current scene, `:open /counterOne` to open an address, and `/increment 2` to act. The CLI prints the changed parts of the scene after each action.

## Presenters

Nothing is drawn without a presenter, and each is imported and given by name: `webPresenter` to `mount` and `present` (`@viliai/libretto/web`), `htmlPresenter` to `html()` (`@viliai/libretto`), and `tuiPresenter` or `cliPresenter` to `mountTerminal` (`@viliai/libretto/web`) and to the terminal session; the `libretto` command names the one each `engage` mode uses. A presenter is a map of renderers by kind (`value`, `group`, `list`, `action`, `link`) and named part (`conversation`, `approval`, `field`, `image`, `sidebar`, `data`), so one of your own is usually `{...webPresenter, approval: myApproval}`. A whole scene may be drawn its own way: `mount`'s `scenes` by address, `html()`'s `scenes` by name. A renderer is given only the tree and the ways to act in it, so whatever it lets a person do is an action of the tree, which every other door has too. The React door goes further: its presenter is the app's own component ([examples/shop/presenter.jsx](examples/shop/presenter.jsx)).

In a host that draws MCP Apps, `mountMcpApp(element, {presenter: webPresenter})` is the page drawn in the conversation when a model calls `show` ([bindings/mcp.md](bindings/mcp.md) section 7c): bundled into one HTML document and given to `mcp({page})`, it draws the scene and follows it with held reads, and what the person does there goes through the same tools the model calls ([examples/clients/mcp-app.js](examples/clients/mcp-app.js)). `mcpPage(file)` makes that document with esbuild, and the command takes it as `--page`: `libretto examples/shop/app.ts engage mcp --page examples/clients/mcp-app.js` opens Inspector, whose Apps tab draws it.

In a browser that has WebMCP, `mount(element, app, context, {presenter: webPresenter, webmcp: true})` offers its scene to an agent as tools ([bindings/webmcp.md](bindings/webmcp.md)): `read`, `open`, `act`, and one for each action, registered and taken back as the scene changes.

## Constraints

Vili takes the library as a dependency, and these hold for every part of it:

- **It runs anywhere JavaScript does:** in a browser and in Node, in a sealed page whose policy allows no code made
  at run time, and in a bare engine such as QuickJS with no `TextEncoder` and no timer. So `src/` uses nothing from
  Node's built-ins or the DOM, never makes code at run time (`eval`, `new Function`), and has no dependency.
- **Parts import apart:** each entry imports only what it uses, and applying a difference imports nothing else of the
  library, so a page can take that alone.
- **Plain JSON values:** reading a tree and applying a difference work on values as `JSON.parse` gives them, without
  wrapping each node. Applying a difference copies only the objects and arrays on a change's path and shares the
  rest, and its caller can cap a path's steps, a string step's length and the number of changes.
- **Hot paths:** applying a difference, reading and writing JSON, and comparing by position are written to be fast
  and stable, since Vili runs them at every tick of a game. `data(json, {description})` hands over JSON that is
  then written without a walk.
- **Reads of one part:** a read and an act may ask for one `part` of a scene and a long list's `last` rows (spec
  6.6). A model's doors ask for them on their own: over MCP and WebMCP a long list comes by its last 30 rows, and an
  answer over 40,000 characters is refused as `large`, naming what the scene holds.
- **Checking arguments is the server's:** the library's check is plain code a server may use, and nothing runs it
  unasked.

## Working on it

Node 26 and pnpm.

```bash
pnpm install
```

Check each TypeScript project, for example:

```bash
npx tsc -p node/tsconfig.json
```

The projects are `tsconfig.json`, `node/`, `site/`, `web/`, `react/` and `fetch/`. The tests in `test` follow an earlier API and wait to be rewritten, so `test/tsconfig.json` and `pnpm typecheck`, which includes it, do not pass yet.

[measure/writing.ts](measure/writing.ts) measures what writing an app's data node by node costs a writer, and what handing it over with `data()` saves. It is a measurement and not a test.
