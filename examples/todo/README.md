# A to-do list, end to end

The smallest app worth the name, and every way to use it. Two files:

- [app.ts](app.ts): the app. One scene, its to-dos and what can be done to each. It uses the library's builder `action`, and nothing in it knows of HTTP, a model or a terminal.
- [server.ts](server.ts): the app served, by the library's `serve`, over HTTP or over a process's input and output.

Node 26 runs the TypeScript as it is. From the repository's folder:

```bash
node examples/todo/server.ts
```

## A person, in a browser

Open http://127.0.0.1:8789. The browser face draws the list from the tree alone: the to-dos as a table with **Finish** and **Remove** on each row, and a form to add one. Open it in two tabs and act in one: the other follows.

## A person, at a terminal

```bash
node node/terminal.ts http://127.0.0.1:8789
```

```
> /add Call the bank
> /todos.finish 1
> /todos.remove 2
```

A row is named by its number as printed, or by its `id`. `:help` lists everything.

## A program, over HTTP

```bash
curl -H 'Accept: application/vnd.libretto+json' http://127.0.0.1:8789/
```

```bash
curl -H 'Accept: application/vnd.libretto+json' -d '{"path":["add"],"input":{"text":"Water the plants"}}' http://127.0.0.1:8789/
```

Read again with the version you were given, and you are sent only what changed:

```bash
curl -H 'Accept: application/vnd.libretto+json' -H 'Libretto-Since: <version>' -H 'Prefer: wait=25' http://127.0.0.1:8789/
```

That `GET` waits until something changes, for up to 25 seconds. Finish a to-do in the browser meanwhile and watch it answer.

For a plain API that needs no knowledge of Libretto (`POST /todos/t1/finish`), and an OpenAPI document, an app declares a map of its scenes: see [the shop](../shop/README.md).

## A model

```bash
node examples/todo/server.ts --mcp
```

That is a Model Context Protocol server over input and output, for a model's host to start. In Claude Code, for one run:

```bash
claude --mcp-config '{"mcpServers":{"todos":{"command":"node","args":["examples/todo/server.ts","--mcp"]}}}' --strict-mcp-config
```

Then ask it to add a to-do and finish the first. It reads the list with the tool `read`, and acts with `act`, naming an action by its path, such as `["todos", "t1", "finish"]`.
