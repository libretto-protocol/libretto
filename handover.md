# Handover: Libretto, while its API is being settled

5 December 2026, fourth handover. For a fresh session. The session that wrote this did the work from the third handover (commit `8d01ecd`, in git history) to here. You have none of its conversation. Read this note first; read other files only when a step needs them.

## 1. Start here

**We are settling Libretto's API with the author, step by step.** The last session built a large redesign in one go, and the author found it hard to follow. From now on the author leads, one step at a time: do one step, show it, and wait for the next instruction. Never take several steps at once, and never run ahead of what was asked.

The author's instruction for you, in substance:

1. **Begin with the app side, as simply as possible.** One scene and nothing else: a counter, shown, with one action, `increment`, that adds one. The state lives in memory; nothing is written anywhere. Write it with the library's helpers for building a scene (`action` for an action; `link` and the others exist for later). Show the author the app's code.
2. **Serve it over HTTP, plainly.** No authentication, no authorization, no plain REST API, no page for a browser, no map: only Libretto's own JSON over HTTP, read with a `GET` and acted on with a `POST`. Show the author the server's code.
3. **Start it,** so that the author can open it in their own browser and see the scene. Tell them the address.
4. **Then wait** for the author's next instruction. Do not build the client side until asked.

What comes after, as the author has said it: the counter grows into a full app, and then, feature by feature, one at a time, into the order app (the shop). Each step settles part of the API.

Things to know for those steps:

- **Use the client and server words** with the author: the server side is where the app runs, and the client side is what reads it (a page, a terminal, a model's host, a program).
- **The author questions why Libretto does authentication at all.** Their view: Libretto specifies what data an app's endpoints give and take, so who is asking may not be Libretto's business. Today every door takes a `seat` function (section 3). For the counter, use the simplest form the code allows (a fixed seat), say so in one line, and leave the question for when the author takes it up. Do not decide it.
- **Show the least code that makes the point.** The author asked for minimal examples, not tens of lines.

## 2. Where things stand

| What | Where | State |
| --- | --- | --- |
| `main` | the `libretto` folder, checked out | The state before the redesign, with the decisions recorded (`4e78e88`). Vili builds against this folder. |
| The redesign | branch `serve-and-mount`, commit `7a35bab` | Built and committed, **not merged**. Its tests are not updated: they still follow the old API (28 type errors under `test/`). |
| Pushed | nothing | Pushing waits for the author's word. |

**Which code to build the counter on is your first question to the author,** in one line: `main` as it is, or the branch. The branch has the shapes the author was reviewing (`serve(app, [http(...)])`); `main` has `serve(app)` and `handler(server, { seat })`. Keep the folder on `main` whenever you are not working: Vili reads the library live from it (section 6). If you work on the branch, use a separate git worktree outside this folder, and remove it when you stop.

What is on the branch, in short (`open-questions.md` decisions 16 to 22 on `main` say each in a sentence):

- **Talk and card are extensions,** `libretto.talk` and `libretto.card` (`extensions/`), no longer in the specification. Section 7 keeps field, image and link.
- **The words:** a glossary in spec section 2. "Binding" became **door** (`bindings/` is `doors/`); "face" became **presenter**; "channel" is not a term.
- **Server side:** `serve(app, doors)`. The doors are `http(nodeServer, { seat, page, map })` and `mcp(process, { seat, name, version, page })`. The transport-free pieces are `httpHandler`, `mcpHandler` and `plain`.
- **Client side:** `mount(place, { from, presenter, routes, parts })`, with `webPresenter` and `terminalPresenter` always given by name, never a hidden default. The terminal prints an action where the tree has it.
- **One import line:** everything comes from `@viliai/libretto`, under Node and in a browser.
- **The shop** is rewritten shorter; the showcase has a Raw tab and shows the server's file apart from the client's.

**Not settled, and the author was confused by it:** the server's `page` option takes a client file. The server only hosts that file (and, for MCP Apps, hands it to the chat host), but nothing in the API says so. The last session proposed this and got no answer:
- the client file always calls `mount` itself, leaving out `from` to read from wherever the page came from;
- the server's option is renamed `client` and only hosts that file.

Bring it up only when the steps reach the client side.

## 3. The author's preferences

Those of the earlier handovers stand (`git show 8d01ecd:handover.md`, section 4, and `git show 226c2ae:handover.md`, section 4). Sharpened in this session:

- **One step at a time,** shown and then waited on. A long turn of many steps is the thing to avoid.
- **Minimal examples.** The least code that shows the idea.
- **No hidden defaults.** What draws a scene is always named, never implied.
- **Bringing a decision:** decide what you are confident of and say so; bring only what you are torn on, with your pick, a runner-up and a short trade-off table.
- **Honesty over advocacy;** everything in the repository and every reply in English; nothing about the author (name, place, language) in any file.
- **Commits** after each piece of work; **pushing** only on the author's word.

## 4. Tests

**Never commit a new test, a new case, a changed assertion or a removed test without the author's explicit yes in chat,** asked once per batch with the twelve-point case in the author's global instructions. Running tests also waits for the author's word, by file. The author prefers to see what is built before tests are written for it.

`pnpm typecheck` needs no permission (on the branch, `test/` fails it until the tests are brought over). Node 26: `source ~/.nvm/nvm.sh && nvm use 26`.

## 5. Running things

Start a server in the background and give the author the address. On `main`:

| Command | What |
| --- | --- |
| `node node/site.ts` | The site on port 8788. |
| `node examples/todo/server.ts` | The to-do list on port 8789. |

On the branch, the shop is `node examples/shop/server.ts` (port 8787, `--mcp` for a model's host), and the site the same as above. Stop what you started before you finish: kill a server by its own command (`pkill -f "^node node/site.ts"`); a pattern that also matches your shell kills the shell.

## 6. Vili

Vili links the library from this folder and builds against whatever is checked out. It imports `mcp` from `libretto/mcp`, `serveStdio`, `Named` and `actionAt` from `libretto/build`, the types, `difference`, `view`, `apply` and `conformance`, and it builds named parts called `talk` and `card`. Merging the branch would break it in two places until its session moves: `talk` and `card` must become `libretto.talk` and `libretto.card` (the library's check refuses a name without a dot that the spec does not define), and `mcp` becomes `mcpHandler` (the branch keeps `mcp` as an alias in `libretto/mcp` until then). Do not message Vili's session about this until the author decides to merge.

## 7. Open, for later

From the third handover, still standing: verb hints for the plain API were decided against (`POST` for every action); B1, how a reader is given a scene's schema (an app's map holds one; the face does not use it yet); the benchmark (planned in `measure/benchmark.md`, to be run just before publishing); names and publishing (decided: `@viliai/libretto`, `github.com/viliai/libretto`, Apache-2.0).
