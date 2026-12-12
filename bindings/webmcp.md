# Libretto over WebMCP

Working draft. 4 December 2026. For [spec.md](../spec.md), working draft, version 0.

WebMCP lets a web page offer tools to an agent in the browser: a model that acts in the page beside the person, or for them. This document says how a page that shows a Libretto scene offers it. It is written against the WebMCP draft of the W3C Web Machine Learning Community Group dated 3 December 2026, which is not a standard and is changing; Chrome offers it as an origin trial. Section 6 says what was read of it.

The browser presenter offers this binding through `mount(element, app, context, {presenter: webPresenter, webmcp: true})`. The page registers its tools with `document.modelContext` where available. Closing the mount removes its tools.

## 1. What is different here

Over the Model Context Protocol a list of tools may not follow one caller's scene, so that binding offers fixed tools (bindings/mcp.md). Over WebMCP the page is the agent's place: it shows one scene to one person, and its tools are registered and taken back by the page as it goes. So here a scene's actions are offered as tools of their own, and the list follows the scene.

## 2. The tools

**Three are always there:**

| Tool | What it does |
| --- | --- |
| `read` | Answers the scene the page shows: `{"address", "version", "tree"}`, with `part` and `cut` where the tree is a view. |
| `open` | Opens another scene in the page, as a link does, and answers it as `read` does. |
| `act` | Takes an action by its path and its arguments, for an action that has no tool of its own (section 3). |

`read` and `open` take `part` and `last` (spec 6.6), as the Model Context Protocol's `read` does (bindings/mcp.md 5.1), and cut the tree the page holds, with no request to the server. Where the agent gives no `last`, a long list of rows is given by its last 30. An answer longer than 40,000 characters is refused with the code `large`, its sentence naming what the scene holds with the size of each, so that the agent reads one part. An act whose changes would pass that size is answered without them, and the agent reads again. A person's page shows the whole scene: these limits are the agent's.

**And one for each action of the scene,** derived from the scene tree by the reference library:

- An action is a tool: its `title`, its `description`, its `input` as the tool's schema.
- An action in a row is one tool for its list. The row's `id` is an argument, `_id`, and `_id2`, `_id3` for lists inside it.
- Where the rows that hold an action differ in its `input` or its `effect`, it has no tool, and is taken with `act`. An empty list's actions have no tool, since no row shows them.
- A tool's name is the action's keys joined by `.`, which WebMCP allows, a part's own member taken without its `$` (`desk.value.say`). A key with any character a name may not have, or a name longer than 128, is written with those characters as `_` and a mark of six characters made from the whole path, the same at every registration. Two actions whose names came out alike are told apart by such a mark.
- An action that is off keeps its tool, and calling it is refused with the action's sentence. So a list of tools does not change each time an action goes off and comes back.

## 3. A tool's answer

A tool answers the protocol's own answer as a value: an act's answer, a refusal included. A refusal is a value and not a rejection, so that the agent reads the app's sentence and its issues by argument. A tool rejects only where the page itself failed.

What an act changed is drawn on the page as it is for the person's own acts: the agent and the person see the same scene.

## 4. Hints

WebMCP's hints differ from the Model Context Protocol's. The draft names four: `readOnlyHint`, `untrustedContentHint`, `consequentialHint` and `debugging`.

| | Hints |
| --- | --- |
| `read`, `open` | `readOnlyHint`, and `untrustedContentHint`: a scene holds what other people wrote in it, a conversation's messages above all, and an agent is told that it is not the page's own word. |
| an action whose `effect` is `read` | `readOnlyHint`, and `untrustedContentHint` |
| an action whose `effect` is `destroy` | `consequentialHint`, and `untrustedContentHint` |
| any other action | `untrustedContentHint` |
| `act`, which may take any action | `consequentialHint`, and `untrustedContentHint` |

An act answers with what changed, which may hold what other people wrote, so every tool says `untrustedContentHint`.

The draft's own sentence for each hint was not read whole (section 6); this mapping is the writer's reading of the names, to be checked against it. Chrome 158 takes all four by these names (section 6).

## 5. The person at the page

The page asks the person before an agent's call takes an action whose `effect` is `destroy`. It does not yet ask before the person's own, as the terminal does (ROADMAP.md, Waiting). Where the person says no, the call is answered with a refusal, code `declined`. This is the face's choice, not the protocol's: a page with no person at it would not ask.

## 6. What was read, and what was tried

Read on 4 December 2026, through a tool that fetches a page and reports on it: the draft's interface (`document.modelContext`; `registerTool` with a tool's `name`, `title`, `description`, `inputSchema`, `outputSchema`, `execute` and `annotations`, and an `AbortSignal` that takes the tool back; `getTools`; `executeTool`; `waitForToolsUntil`), its rule for a name (1 to 128 of ASCII letters, digits, `_`, `-` and `.`), that a name registered twice is refused, that `execute` is given the arguments and an options object with a signal and may answer a promise of any value that JSON can carry, and the names of its four hints. About half of the draft's text was read; the rest, its section on security among it, was not.

Tried on 4 December 2026, in a browser without WebMCP, with a stand-in for `document.modelContext` put into the page that follows the rules above: the three tools and the scene's own, taken back and registered again as the page moved between scenes and as an item list emptied and filled; an action started from a tool that moved the page; a refusal of the app's, a refusal by argument, a missing and an unknown row `id`, all answered as values; an action that cannot be undone declined by the person; an action by its path through `act`; and a refused scene, after which only the three tools were left. No browser with WebMCP was tried that day.

**Tried in Chrome 158 on 5 December 2026,** which has WebMCP of its own, on the example shop's face served on `127.0.0.1` with no origin trial token (whether a setting of that browser or Chrome's own default made it available there was not checked). The calls were made from the page with Chrome's own `getTools` and `executeTool`, as an agent in the browser would make them; no agent of Chrome's own was asked to use the page.

- `document.modelContext` is Chrome's own (`ModelContext`, its methods native), and `registerTool` took every tool the face registers, with no error.
- `getTools` answered each tool with its `name`, `title`, `description`, `inputSchema` and `annotations` as registered, and the page's `window` and `origin`. The annotations came back with all four hints, each `true` or `false`.
- `executeTool` takes the `Tool` object that `getTools` answered, not a name, and the arguments as an object; a string of JSON is refused. It answered each call with the tool's value as a string of JSON.
- The list followed the scene: on the shop's orders, `read`, `open`, `act` and `start`; after `open` of an order, `add`, `pay`, `items.remove` and `desk.value.say` in place of `start`, `pay` and `act` with `consequentialHint`. Chrome sent `toolchange` events as it changed.
- `add` with an item the shop does not sell, and with none, was answered as a value: `invalid`, with the sentence and `issues` by argument. `add` with one it sells was taken, with its value and the changes, and the page drew the new row as for the person's own act. `items.remove` with that row's `_id` took it out again; with an `id` no row has, `gone`, as a value.
- No error in the page's console.

Not tried: an action whose `effect` is `destroy` (`pay`), so section 5's question to the person was not seen in Chrome; and an agent of the browser's own choosing which tool to call.

Found while trying, and fixed: while the page read a scene again whole, between two trees, every action's tool was taken back for a moment and registered again, and an agent's call in that moment found no tool. The tools now stay as they were until the next tree.
