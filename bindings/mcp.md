# Libretto over the Model Context Protocol

Working draft. 4 December 2026, updated 8 December 2026. For [spec.md](../spec.md), working draft, version 0.

This document says how the three requests of spec section 6 travel over the Model Context Protocol, so that a model in any host reads a scene and acts in it, and how a server draws a scene for the person in the conversation where the host can (section 7c). It is written against that protocol's revision 2026-07-28, the latest released on the day above, and a server that follows it also answers a client of an earlier revision (section 8). Section 10 lists what was read of that protocol and what was not checked.

The reference library serves MCP with `app.serve('stdio', 'mcp', options)` or `app.serve(url, 'mcp', options)`. A server of one's own can use `app.handler(mcp(options), http({path}))`.

Use `libretto examples/counter/app.ts engage mcp --context userName=Reader` to open the official MCP Inspector, and add `--page examples/clients/mcp-app.js` to offer the scene as an MCP App too (section 7c). Libretto gives Inspector a command that serves that module over stdio. For an existing server, `libretto localhost:8791/mcp engage mcp` opens Inspector with its HTTP URL. The first launch downloads Inspector through npm. A host can start `libretto examples/counter/app.ts serve - mcp` directly over stdio.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as RFC 2119 defines them.

## 1. What decides the shape

Three facts about the protocol decide most of this binding.

- **It has no session.** Since revision 2026-07-28 a server keeps nothing for a connection: no handshake, no session header. An open connection "is not a conversation or session", and state that spans requests "MUST be referenced by an explicit identifier the client passes on each request". Libretto already works this way (spec 6.1): a reader keeps its address and its version, and what a server keeps is a cache.
- **A list of tools is the server's, not a conversation's.** The list a server answers "MAY change over time" but "MUST NOT vary per-connection or as a side effect of other requests on the connection". It "MAY vary by the authorization presented on the request". So the tools cannot follow the scene one model has open. They can follow who the caller is, and what the app holds now.
- **A model is given a turn only by an answer.** A notification reaches the host, not the model. What wakes a model is the answer to a call it made.

So the binding is made of a few fixed tools that carry the three requests as they are. A second form, a tool for each action of every scene made from a map an app declared, was drafted and taken out on 5 December 2026 (section 9).

## 2. The fixed tools

A server that conforms to this binding offers four tools. Their names and arguments are the same in every app, so a model that has met one app through them knows the next.

| Tool | The request | Hints |
| --- | --- | --- |
| `read` | read (spec 6.1) | `readOnlyHint: true` |
| `act` | act (spec 6.2), for an action whose `effect` is not `destroy` | `destructiveHint: false` |
| `destroy` | act (spec 6.2), for an action whose `effect` is `destroy` | `destructiveHint: true` |
| `check` | check (spec 6.5) | `readOnlyHint: true` |

Every one has `openWorldHint: false` unless the server's set-up says the app reaches outside itself.

### 2.1 `read`

| Argument | |
| --- | --- |
| `address` | The scene to read. Required. |
| `since` | Optional. The version the model last read at this address. |
| `wait` | Optional. Seconds the server may hold the call (section 5). |
| `settled` | Optional. `true`: answer once nothing more is coming. |
| `part`, `last` | Optional. A read of one part (spec 6.6, and section 5.1). |

The answer is the answer of spec 6.1, with nothing added and nothing taken away: the whole tree, a difference, another address, or a refusal.

A server SHOULD say in its own instructions, or in the tool's description, which address to read first. Where it says nothing, a model reads `/`.

### 2.2 `act` and `destroy`

| Argument | |
| --- | --- |
| `address` | The scene the action is in. Required. |
| `path` | The action's name: a list of strings (spec 3.8). Required. |
| `input` | Optional. The action's arguments, an object. |
| `at` | Optional. The version the model had read when it chose the action. |

The answer is the answer of spec 6.2.

The two tools do the same thing and differ in what they may be asked. A host that asks a person before a model acts goes by a tool's hints, and one tool can have only one set of hints. So an action that cannot be undone has a tool of its own:

- `destroy` takes only an action whose `effect` is `destroy`, and `act` takes every other.
- An action sent to the wrong one of the two is refused, with a sentence that names the right tool and the code `effect`. Nothing is done.

An action whose `effect` is `read` is taken through `act`. A host may then ask a person where it need not have, which costs a question and risks nothing.

### 2.3 `check`

Its arguments are `address`, `path` and `input`, and its answer is the answer of spec 6.5. A model seldom needs it, since a refused act already says why. It is here so that the binding carries all three requests, and a program or a face that reaches an app through this protocol has it.

## 3. What an answer holds

A tool's answer carries a request's answer in two places, as the protocol asks:

- `structuredContent` is the answer itself, as spec section 6 writes it.
- One text block holds the same JSON as text.

Nothing else is put into the text. A model reads the JSON, as every seat does.

**A refusal is an answer with `isError: true`.** Its `structuredContent` is the refusal of spec 6.3 and its text is the same JSON. The protocol means exactly this by a tool's execution error: a failed check of the arguments or a rule of the app, said so that a model can put it right and call again. A refused read, a refused act and a failed check (`"ok": false`) are all answered so.

A call whose own arguments are not what section 2 says (no `address`, a `path` that is not a list of strings) is refused in the same way, with the code `invalid` and a sentence that says what to give. The protocol asks for this: arguments that do not fit are a tool's error, which a model reads, and not the protocol's, which it may never see.

A protocol error is kept for what is not a refusal: a tool the server does not have, or a message that is not the protocol's.

None of the four tools declares an output schema, since each has several shapes of answer.

**What a model is told about versions.** The description of `read` says that an answer names a version, and that handing it back as `since` gets only what changed. The description of `act` says the same of `at`: with it, the answer carries the changes the action made, and a second read is saved.

## 4. Versions, and who keeps them

A version is an argument, and the server keeps nothing for a caller between calls. This is spec 6.1 unchanged, and it is also what the protocol's rule on state requires.

A model that hands back the version it read gets a difference. A model that hands back nothing gets the whole tree, which is always right and only larger. A model that hands back a version the server no longer knows gets the whole tree too.

A server MUST NOT remember, for a connection or a process, which scene a caller has open or which version it read. Two conversations may share one connection.

## 5. A read that waits

A read with `wait` or `settled` is held by the server, and its answer is what gives the model its next turn. This is how a model follows a conversation or waits for the outcome of what it did.

Hosts cut a call that runs long, each at its own time (section 10). So:

- A server has a longest hold, chosen at set-up (the library's option `longest`). Where none is chosen it is 20 seconds.
- A `wait` above it is held for the longest hold and answered "nothing changed". The model calls again.
- The description of `read` says how long a call may be held, so a model does not expect more.

The protocol's own way of running a call for long (its tasks, an extension since revision 2026-07-28) is not used. A held read that is cut loses nothing: the model reads again from the version it holds.

A server that can send the notification for a changed resource or a changed list of tools MAY do so. Nothing in this binding depends on it.

### 5.1 A large scene

A host caps what one answer may hold (section 10), so the binding reads less than the scene where it must. Two rules are its own:

- A server has a `last` that it uses where a model gives none, chosen at set-up (the option `last`), 30 where nothing is chosen. So a long list reaches a model by its last rows, with `cut` saying how many it has (spec 6.6). A model that wants more gives a larger `last`. An act that gives `at` is answered with changes between the same views.
- A server has a greatest size of answer, chosen at set-up (the option `most`), 40,000 characters where nothing is chosen. A read whose answer would pass it is refused with the code `large`, and the sentence names what the scene holds at its top, with the size of each, so that the model reads one of them by `part`. An act whose changes would pass it is answered without them: the action was taken, and the model reads again.

The library's `mcp({...})` takes these as `McpOptions`, beside `name`, `version` and `title` (the server's, as `serverInfo` says them), `instructions` (said to a model ahead of the binding's own), `first` (the address a model reads first), `openWorld` (the tools' hint), `origins` (the browser origins let in over HTTP), `asking` (section 7a) and `page` (section 7c).

Section 6, tools made from an app's map, was taken out (section 9).

## 7. Who the seat is

A server decides the seat of each request from what the transport proves about the caller, and from nothing the caller merely says.

- Over HTTP, the seat comes from the access token on the request, which the protocol's authorization has the server check. The server's set-up maps a checked token to a seat.
- Over standard input and output, the process serves one seat, chosen when it is started.
- A server MUST NOT take a seat from a tool's argument, or from the name a client gives itself.

How a token is issued and what it holds are the app's, as spec section 1 says of every seat.

## 7a. Asking the person, while a call runs

An action sometimes cannot go on until the person answers: a confirmation, a disclosure to accept, a choice. The protocol's elicitation asks the person through the host, never the model. This is the binding's, not Libretto's: the three requests have no question in them, and a face asks a person its own way.

The app is given a way to ask through its seat. Where the client can be asked, the server makes the call as a seat that can ask, `ask({ key, message, requestedSchema })`, answered `accept` with what the person gave, `decline`, or `cancel`. Where it cannot, the seat has no way to ask, and the app answers the call with a sentence that says what waits for the person, as a refusal of its own.

A client can be asked where it declared the capability `elicitation`, empty or with `form`. A question is a form: a flat object of strings, numbers, booleans and choices. A secret (a password, a key, a token, a payment's details) is never asked this way; the app says where it is to be set.

How the question travels depends on the era (section 8):

- **Revision 2026-07-28** has no requests from a server. A call that asks is answered with `"resultType": "input_required"`, its question under `inputRequests` by its key, and `requestState`. The client calls again with the person's answer under `inputResponses` and the same `requestState`, and **the call is run again from its start**, `ask` now answering at once. So an action asks before it changes anything. `requestState` carries the answers of earlier questions of the same call. It is no more trusted than `inputResponses`, which the same client sends.
- **Earlier revisions** have a connection. The server sends `elicitation/create` to the client while the call runs, and waits for the answer. The capability is the one declared in `initialize`, which the transport remembers.

## 7b. Over HTTP

The binding rides the protocol's own HTTP transport (Streamable HTTP), answering with JSON and never with an event stream, since it sends nothing unasked:

- Each message is the body of a `POST` to the binding's path, and its answer the response's body, `200` and `application/json`.
- A notification, or a client's answer to the server, needs no answer: `202` with no body.
- A body that is not JSON is `400`, with the protocol's parse error as its body. Any other method is `405`, with `Allow: POST`.
- **The `Origin` header,** which the protocol requires a server to check against DNS rebinding: a request that has one is taken only where that origin is one the server was told to take (`origins`), and is `403` otherwise. A request with none, as a model's host sends it, is taken. A page in a browser on another site cannot reach the server through the person's browser.
- The seat comes from the request (section 7). A server MAY refuse a request before reading its message, as for a seat it cannot prove, with `401`.

A question for the person (section 7a) reaches a client of revision 2026-07-28 over HTTP as over any transport. A client of an earlier revision is asked only over a connection, which this transport does not keep, so it is not asked.

## 7c. The scene drawn for the person, in the conversation

A host that speaks the extension MCP Apps (`io.modelcontextprotocol/ui`, its specification of 26 January 2026) draws a page a server gives it in the conversation, in a sandboxed frame, beside a call of a tool. A server MAY offer a scene that way. Then the person reads the scene where the model works, and does what it offers there themselves.

- **The tool `show`,** beside the four, with `address`: it shows the person the scene there. Its `_meta.ui.resourceUri` names the page, `ui://libretto/scene`. It answers what `read` answers without `since`, so the model sees what the person is shown, and a host that cannot draw the page still gives the model the scene. The model calls it where the person would rather see the scene, or should act there themselves; `read` draws nothing.
- **The page** is the resource at that address, of the type `text/html;profile=mcp-app`, listed by `resources/list` and given by `resources/read` as one HTML document that holds all it needs, since the frame loads nothing from elsewhere: a presenter, its look, and the code below. Its `_meta.ui` says `prefersBorder: true`. A server that offers it says `resources` in its capabilities.
- **What the person does there goes through the host** as calls of the same tools: `read` to draw the scene and to follow it, `act` and `destroy` to take an action, `check` where a presenter checks. So the person and the model act through one door, on one tree, as one seat: the seat of the connection. An action is sent to `act` first, and to `destroy` where `act` refuses it with the code `effect`, so a host that asks before a tool that cannot be undone asks the person as it would ask for the model.
- **The page follows the scene with held reads:** a read with the version it holds as `since` and `wait`, again each time one is answered. What the model or anyone else does shows in the page as it happens, a reply written word by word too.
- **The page talks to the host and to nothing else,** by the extension's messages over `postMessage`. It opens with `ui/initialize` (`protocolVersion` `2026-01-26`, `appInfo`, `appCapabilities`) and `ui/notifications/initialized`; takes the address from `ui/notifications/tool-input`; takes the host's theme from `hostContext` and `ui/notifications/host-context-changed`; says its height as it changes with `ui/notifications/size-changed`; and stops on `ui/resource-teardown`.
- **The page asks nothing of the frame that a sandbox may refuse.** It sends a form on its button and on Enter, never through the form's own `submit`, which a frame without `allow-forms` never fires.

The tool list is the same at every listing, as section 1 requires, so `show` is listed to a host that cannot draw the page too; its answer is the scene, which serves that host's model as `read` does.

The reference library has it as the binding's option `page`, the HTML document. The page's script is `mountMcpApp(element, {presenter})` of `@viliai/libretto/web`, the web presenter's `mount` with the host in place of an app ([examples/clients/mcp-app.js](../examples/clients/mcp-app.js)). `mcpPage(file)` of `@viliai/libretto` (under Node) bundles such a module and the stylesheets it imports into the one document, with esbuild, which it loads only when called; any other bundler does as well. The command takes it as `--page <file>`, wherever it serves `mcp`, over stdio too, and `examples/server.js` offers it.

**What was tried, and what was not.** On 8 December 2026, the example counter and shop from the showcase, in two hosts. One is a stand-in written here from the specification (`site/showcase-mcp-app.ts`), which draws the page in a frame sandboxed with scripts alone: the page opened, drew the scene in the host's dark theme, took an increment, added an item on Enter, said a message to the desk and showed the reply, paid through `act` and then `destroy`, and showed an increment the model made through the MCP door while it was open. The other is MCP Inspector 2.18.0, which draws MCP Apps through the official host library behind its own sandbox proxy on another origin, and spoke revision 2025-11-25 to the server: it listed `show` as an app, called it with `/orders/42`, drew the order, and took a message said to the desk from the page, whose reply showed there. Then, with the command's `--page`, Inspector started the shop as a program over stdio, drew `/orders/42`, and took a row's Remove from the page. **No chat host has been tried.**

## 8. Two eras of the protocol

The protocol's revision 2026-07-28 took out the handshake that every earlier revision opens with. A host may be on either side of that, so a server answers both, as the protocol allows, and tells them apart by how the client opens:

- A request that says its revision in its own `_meta` is answered as revision 2026-07-28 asks: every result names its kind, a list says how long it may be kept, and `server/discover` says what the server is.
- An `initialize` request is answered in the client's revision where the server knows it, and in the latest earlier one where it does not. Requests that follow are answered as that era asks.

The server remembers nothing of either between two messages. The tools and their answers are the same in both.

## 9. The choices, and why

Adopted on 4 December 2026, on the author's instruction to adopt what the draft's writer was confident of. Each can be reopened.

1. **The fixed tools are the binding.** The protocol settles it: a list of tools may not follow a connection, so it cannot follow the scene a model has open. Hosts point the same way: two interfaces that models are called through fix the list for a whole conversation, and one host reads it again only when a person asks. Before the protocol's revision was read, the fixed tools were meant as the fallback.
2. **They are `read`, `act`, `destroy` and `check`,** where "open, read, act" was first agreed. With no session there is no scene held open for a caller, so opening a scene is reading its address. `destroy` is how `effect` reaches a host's hints when one tool carries every action. `check` is there so that all three requests travel.
3. **A model reads the state in a tool's answer,** and nowhere else for now. The protocol's resources are for a host to offer a person. Few hosts let a model read one by itself, and the largest family of hosts does not follow a resource's changes.
4. **An answer's text is the request's answer as JSON,** in both places. Whether it is the whole tree or a difference is the model's choice, by giving `since` or `at`.
5. **A version is kept by the model,** as an argument, or not at all. A model that forgets pays with a larger answer and nothing else.
6. **The seat is what the transport proves:** a checked token over HTTP, the process's own seat over standard input and output.

**Taken out on 5 December 2026.** A tool for each action, made from an app's map (its names, its rows, its actions that are off, its output schema). The library that made it was replaced, and the map with it. The scene drawn for the person in the conversation was taken out with it, and built again on 8 December 2026 on the web presenter (section 7c). A tool for each action can be made again from the scenes' shapes (spec 6.9), which say every action the server knows a scene can offer, where a host is found that needs it; without one, everything goes through `act`, which works in every host that was looked at.

## 10. What was read, and what was not checked

Read on 4 December 2026. The sentences quoted in section 1, and the shapes of the protocol's messages that the library writes (a request's `_meta`, `server/discover`, a list of tools, a tool's answer, the errors, the handshake of the earlier revisions), were read word by word from the protocol's own repository. What is said of hosts came through a tool that fetches a page and reports on it.

- **The protocol, revision 2026-07-28:** no session and no handshake; the rule on a list of tools; a tool's name ("SHOULD be between 1 and 128 characters", ASCII letters, digits, `_`, `-` and `.`); a tool's hints; a structured answer of any JSON value that fits the output schema, with the same JSON in a text block; a tool's execution error for a failed check of the arguments and for a rule of the app; tasks moved out of the core into an extension. A draft after it existed and had only small changes.
- **A tool's name elsewhere:** one provider's interface takes only letters, digits, `_` and `-`, up to 128. One host leaves out a tool whose name with the server's in front passes 128, and another cuts it at 63.
- **A changed list of tools:** one coding host fetches the list again when told. Two interfaces through which models are called record the list once for a conversation. One chat host reads it again when a person asks.
- **How long a call may run:** one host cuts a call over HTTP at 60 seconds unless set otherwise, a family of chat hosts at 240 seconds, and one library for agents at 5 seconds unless set otherwise.
- **How much an answer may hold:** one host warns at 10,000 tokens, stops at 25,000 unless set otherwise, and writes an answer over 50,000 characters to a file in its place. A family of chat hosts takes about 150,000 characters.

- **MCP Apps, its specification of 26 January 2026** (section 7c): read on 8 December 2026 through a tool that fetches a page and reports on it, and the shapes of the messages the page sends checked against the host library that MCP Inspector 2.18.0 carries (`@modelcontextprotocol/ext-apps` 2.0.4). Its draft after that date was not read.

Not checked, or not found:

- **One host was tried, once.** On 4 December 2026 a coding host, version 2.1.325, started the example shop as a program and listed the four tools. Asked to open an order, add an item, ask the desk and wait for its reply, a model made four calls and none was refused: a read, an act that gave `at` and was answered with the changes, an act in the conversation that was answered `busy`, and a read with `settled` that was held until the reply was finished. It gave no `since` on that last read and so got the whole tree. Which revision of the protocol the host spoke was not looked at. Everything else about hosts is from their documents.
- What several hosts do with a changed list, how long they let a call run and how much they take: their documents did not say, or could not be read on that day.
- Which revision each host speaks.
- The protocol over HTTP is written (section 7b) without its authorization, and was tried by hand with `curl` on 5 December 2026: a list of tools, a ping, a notification answered `202`, a body that is not JSON, a `GET`, and an `Origin` that was not given. Over a process's input and output it was tried by hand with a few messages, not from a host.
