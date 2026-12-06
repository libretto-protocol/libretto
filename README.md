# Libretto

A libretto is the words of an opera, apart from any staging of it.

Libretto is a protocol for apps. An app shows each of its screens as one tree of state and actions, and everyone who uses the app reads that same tree: a person through a face that draws it, a model, a program. What one of them can do, the others can do.

The design comes from Vili, a platform of apps, in whose engine it was worked out.

**Status: working draft, version 0.** Nothing is stable. A reference library, version 0.1.0, is written from the spec's text, with three example apps: a to-do list, a shop, and the shop drawn by a React client.

- [spec.md](spec.md): the data model, its JSON encoding, differences, the requests, and the parts that mean the same in every app.
- [open-questions.md](open-questions.md): what is decided, what was adopted, and what is left for a later version.
- [ROADMAP.md](ROADMAP.md): the work still to do, in order, and what waits.

- [bindings/http.md](bindings/http.md): how the requests travel over HTTP, over a port or a Unix domain socket, with a live stream of a scene's changes.
- [bindings/webmcp.md](bindings/webmcp.md): how a page that shows a scene offers its actions as tools to an agent in the browser.
- [bindings/mcp.md](bindings/mcp.md): how the requests travel over the Model Context Protocol, so that a model reads a scene and acts in it.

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
The showcase stops its Inspector when it shuts down.

Then open http://127.0.0.1:8788: the library's documentation is [site/library.html](site/library.html), server side and client side, each function beside an example; and the explainer ([site/index.html](site/index.html)), written for people who work on standards, its prose beside its code, with the showcase a link away. The specification and its bindings are drawn from their Markdown at [site/spec.html](site/spec.html).

## The library

It is TypeScript with no dependency when it runs, and it uses nothing of Node and nothing of a browser, so it runs in both and in a bare JavaScript engine. It never makes code while it runs. Node 26 runs the source as it is, by stripping the types.

A tree has two forms.

- **The written form** is the JSON of spec section 4, held as the values `JSON.parse` gives: a group is a plain object, a list is an array, an action or a named part is an object with the member `$`. Reading, paths and differences all work on this form, so a tree is never wrapped or converted, and the engine's own `JSON.parse` and `JSON.stringify` read and write it. A plain object does not keep the place of a key that reads as a whole number, and spec 3.2 gives that place no meaning.
- **The built form** is what a server makes a tree from: an action and a named part are objects of their own kind, and a server attaches what an action does to the action.

Each part is an entry of its own and imports only what it uses. Two entries need Node and are kept outside `src`, where nothing else imports them: `@viliai/libretto/stdio`, and `@viliai/libretto/http` as Node resolves it (any other runtime gets only the binding in `src/http.ts`). The terminal face's program, `node/terminal.ts`, is there too, and the browser face, which needs the DOM, is in `web`.

| Entry | What it holds |
| --- | --- |
| `@viliai/libretto/apply` | Applying a difference, in two forms: `apply` shares whatever did not change with the tree it was given, and `applyInPlace` writes into it. It imports nothing that runs. |
| `@viliai/libretto/json` | Looking at a tree in the written form by the app's own keys, with the marks read and the `$` escape taken off. |
| `@viliai/libretto/build` | The built form: `action`, `part`, `link`, `talk` and the rest, `toJson`, `write` and `fromJson`. |
| `@viliai/libretto/path` | Finding what a path names, and listing a tree's actions with their names. |
| `@viliai/libretto/check` | A check that a tree fits spec section 3, each failure a sentence that names the path. |
| `@viliai/libretto/difference` | Making a difference from two trees. |
| `@viliai/libretto/arguments` | Checking arguments against an action's `input`, for the schemas of spec 3.4. |
| `@viliai/libretto/server` | A simple server for an app that has no versions, waits or cache of its own. |
| `@viliai/libretto/reader` | A reader: it holds a tree and its version, applies what it is answered, and reads whole where a difference does not fit. |
| `@viliai/libretto/view` | A view: one part of a scene, and long lists by their last rows (spec 6.6). |
| `@viliai/libretto/text` | The three requests carried as JSON text, as a binding carries them. |
| `@viliai/libretto/mcp` | The binding for the Model Context Protocol: four tools on a server's three functions, taking and answering that protocol's messages as JSON values. It knows no transport. |
| `@viliai/libretto/mcp-reader` | The reader's half of that binding: the three functions asked of a server that speaks the Model Context Protocol, through its four tools, with the person's questions answered. It knows no transport. |
| `@viliai/libretto/http` | The binding for HTTP, for readers that know Libretto: a request and a response as plain values, and the reader's half, `httpSeated`. It knows no transport. Under Node the same entry also gives `handler`, a request handler for Node's own server, with the live stream: `createServer(handler(server, { seat })).listen(8787)`. Libretto has no server of its own. |
| `@viliai/libretto/terminal` | `Tui` presents a scene as keyboard controls and forms. `Session` presents it as text and slash commands. Both work in a real terminal and a browser. |
| `@viliai/libretto/tools` | A scene's actions as tools, one rule for every binding that offers a list of tools: names, a row's `id` as an argument, and a call back to a path. |
| `@viliai/libretto/map` | An app's map: every scene it can show, with what each holds and offers; the plain form of a tree; and a check that a tree fits its map. |
| `@viliai/libretto/plain` | The plain web API made from a map, for programs that know nothing of Libretto, and its OpenAPI document. On Node, `handler` also serves Swagger UI for it at `/.libretto/api`. |
| `@viliai/libretto/stdio` | The Model Context Protocol over a process's input and output, one message a line: `serveStdio` for a server, and `startProgram` for a reader that starts one. The only entry that needs Node. |
| `@viliai/libretto/conformance` | A suite that drives any server through its three functions and says where it departs from the spec. |

A server is three functions, each called as one seat: read, act and check. The reader and every binding are built on those three. An engine that has its own versions and waits writes the three itself and uses the other parts. An app that has nothing of its own gives one function to `serve`:

```ts
import { action, serve } from '@viliai/libretto';

let count = 0;
const server = serve(() => ({
  tree: {
    count,
    add: action({ description: 'Adds one to the count.' }, () => { count += 1; }),
  },
}));
```

## Talking to the Order desk

Open Simple Shop in the showcase and choose **SysAdmins**. In the TUI, press `t` to focus the Desk, press Enter to edit, type your message and press Enter to send. The order puts its Desk in a right-hand sidebar. The scene takes 60% of the split and the Desk takes 40%. Your messages align right and replies align left, with speakers above their messages. The composer below the horizontal rule grows to three visible rows and keeps the caret in view. It stays at the bottom while you scroll with the arrows or Page Up and Page Down. If a reply arrives while you are reading older lines, a new-message indicator appears. Esc keeps your draft and leaves typing mode. Then `t` or `T` cycles forward or backward through the panes. Ctrl+T and Ctrl+R also work while editing when the terminal forwards them. Press a digit from 1 to 9 outside editing to focus that pane, or Ctrl+digit where available.

In the CLI, `:t` lists the talks. Enter `:t desk.value` to see the conversation and send plain text at the talk prompt. Each finished reply appears once above your current input. `:back` returns to the order. The default web presenter also shows the Desk beside the order. The HTML binding can finish a reply with JavaScript disabled.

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
libretto http://127.0.0.1:8791/messages engage cli
```

With interactive input and output, `libretto <target>` opens the TUI. Tab and Shift+Tab visit each field, button and link in order. Up/Down or `k`/`j` move between rows. Left/Right or `h`/`l` move within a row. Enter edits the focused field or presses the focused button. While editing, Tab keeps the change and Esc cancels it. A button keeps focus after an action, and each action remembers its fields for the session. Press `H` for the widget and keyboard guide. In a choice field such as Product, press Enter and use the arrows to select a value. In text fields, the address prompt and the talk composer, Ctrl+W deletes the previous word and Ctrl+U deletes back to the start of the line. Terminals that distinguish modified Backspace also support Ctrl+Backspace for a word and Ctrl+Shift+Backspace for the whole line. Press `o` to open an address and `q` to quit. An action marked `destroy` asks for confirmation. Over SSH, allocate a terminal with `ssh -t`.

Focus a group, list or list item heading and press Left or `h` to fold it, Right or `l` to unfold it, or Enter to toggle it. Page Up and Page Down scroll the focused pane. Headings start expanded. Use `libretto examples/shop/app.ts engage tui --collapsed` to start with every heading folded. The optional value can be `all`, `groups` or `lists` (also `group` or `list`). The scene root stays open.

A TUI array field with `uniqueItems: true` and a fixed list of item choices opens an inline checklist. Use Up/Down to move, Space to toggle, Enter to accept, or Esc to restore the previous selection. Other arrays use ordered input and can include repeated values when the schema permits them.

The CLI numbers each choice in the order shown. On the shop order, `/add name=1` selects Tea, 250 g. For an argument with multiple choices, enter comma-separated numbers such as `products=1,3`.

Piping commands selects the CLI. You can also choose it with `engage cli` or `engage terminal`. Type `:help` for the current scene, `:open /counterOne` to open an address, and `/increment 2` to act. The CLI prints the changed parts of the scene after each action.

## The browser face

The HTTP server on Node gives a browser that asks for a page the browser face, at the scene's own address; the face then reads that same address as JSON. So `http://127.0.0.1:8787/orders/42` opened in a browser is the order, drawn for a person from the tree alone: plain values as pairs, a list of plain rows as a table with its row actions, an action as a button or a form drawn from its `input`, a talk as a conversation whose reply grows word by word. A form is checked with the server as it is typed (spec 6.5); an action that is off is shown disabled with its sentence; an action that cannot be undone asks first; a link moves the page's URL, so back and forward work. While the page is open, a read is always held, and the page is drawn again as the scene changes, with what a person has typed kept.

It needs no build and no framework. The face (`web/face.ts`, `web/face.css`) and the library's source it imports are served under `/.libretto/`, their types stripped by Node as they are served. That prefix is the face's while it is served, and `handler(server, { face: false })` serves no face. The face asks for a token where the server asks who the person is, and keeps it in the browser.

**Presenters.** Nothing is drawn without a presenter, and each is imported and given by name: `webPresenter` to `mount` and `present` (`@viliai/libretto/web`), `htmlPresenter` to `html()` (`@viliai/libretto`), and `tuiPresenter` or `cliPresenter` to `mountTerminal` (`@viliai/libretto/web`) and to the terminal session; the `libretto` command names the one each `engage` mode uses. A presenter is a map of renderers by kind (`value`, `group`, `list`, `action`, `link`) and named part (`talk`, `card`, `field`, `image`, `sidebar`), so one of your own is usually `{...webPresenter, card: myCard}`. A whole scene may be drawn its own way: `mount`'s `scenes` by address, `html()`'s `scenes` by name. A renderer is given only the tree and the ways to act in it, so whatever it lets a person do is an action of the tree, which every other door has too. The React door goes further: its presenter is the app's own component ([examples/shop/presenter.jsx](examples/shop/presenter.jsx)).

In a browser that has WebMCP, a presenter mounted with `{webmcp: true}` offers its scene to an agent as tools (bindings/webmcp.md): `read`, `open`, `act`, and one for each action, registered and taken back as the scene changes.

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
  and stable, since Vili runs them at every tick of a game. `raw()` hands over a value known to hold no key
  starting with `$`, which is then written without a walk.
- **Checking arguments is the server's:** the library's check is plain code a server may use, and nothing runs it
  unasked.

## Working on it

Node 26 and pnpm.

```bash
pnpm install
```

```bash
pnpm typecheck
```

[measure/escape.ts](measure/escape.ts) measures what the `$` escape costs a writer, and what handing a value over with `raw()` saves. It is a measurement and not a test.

The tests are in `test`, one file for each part, and run with Node's own runner:

```bash
node --test --test-reporter=spec test/*.test.ts
```
