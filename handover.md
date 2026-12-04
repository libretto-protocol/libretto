# Handover: the whole of the Libretto work

4 December 2026, second handover. For a session that takes over everything. The session that wrote this did the work from the first handover (now in git history, commit `51296b8`) to here, 33 commits on `main`. You have none of its conversation: read this note, then the files it names, before you write anything.

## 1. What this is

The author builds Vili, a closed-source platform of apps. In Vili an app's screen is described once, as what it shows and what can be done, and every client reads that one description. Libretto is that idea as an open protocol anyone can use without Vili: "protocols, not platforms". The unit is the **scene**: what one reader is shown at one address at one moment, as one JSON tree of state and actions, an action that cannot be done now saying why (`off`). Every door is made from it: a person's face, a terminal, a model (the Model Context Protocol, WebMCP), a program (HTTP, a plain API with OpenAPI).

Motto, the author's: **"One scene to rule them all, and in JSON bind them."** The pun is real: each door is a *binding*.

"Libretto" is a working name. The npm name, the licence and the public GitHub address are not chosen; the author will settle the package name in conversation.

## 2. Where things stand

Everything below is committed on `main` in `/home/gwn/proj/vili/libretto`. **Nothing is pushed.** No licence file, no licence field, package private.

| Area | Where | State |
| --- | --- | --- |
| The spec | `spec.md` | Version 0. This session added 6.6 (a read of one part: `part`, `last`, answers `part`, `cut`) and the key on an act (6.2, `key`). |
| Decisions | `open-questions.md` | The record of every decision. Keep it true. (The explainer no longer has an open-questions section; this file stays the project's own.) |
| HTTP binding | `bindings/http.md`, `src/http.ts`, `node/http.ts` | Address is the resource; headers carry the protocol's members (`Libretto-Since`, `Prefer: wait`, `If-Match` = `at`, `Idempotency-Key` = `key`, `Libretto-Part/Last`, `Libretto-Request: check`); refusals are problem documents; event stream; Unix socket; section 8 the map and plain API; 8a the browser face. |
| MCP binding | `bindings/mcp.md`, `src/mcp.ts`, `node/stdio.ts` | Four fixed tools `read`, `act`, `destroy`, `check`; answers both the 2026-07-28 revision and earlier handshake revisions; with a map, one tool per action (section 6). Tried once in Claude Code (a model used the shop, no call refused). |
| WebMCP binding | `bindings/webmcp.md`, `web/webmcp.ts`, `src/tools.ts` | The face registers `read`, `open`, `act` and one tool per action with `document.modelContext`. Tried only with a stand-in: the author's Chrome 157 has WebMCP off (origin trial / a flag, flag name unverified). |
| The map | `src/map.ts`, `src/plain.ts` | Optional `AppMap`: scenes by template, state schema, actions keyed by path with `[]` for rows. Gives the plain API (`GET /orders/42`, `POST /orders/42/items/b7/remove`), links as `{href, …}`, an OpenAPI 3.1 document at `/.libretto/openapi.json`, Swagger UI at `/.libretto/api`, MCP tools per action. A tree is checked against its map (`fitsMap`, `serve(..., { checked, map })`). Libretto readers ask for `application/vnd.libretto+json` (a working media type). |
| Faces | `web/face.ts` (`mount`), `web/present.ts`, `web/terminal.ts`, `src/terminal.ts`, `src/session.ts`, `node/terminal.ts` | Browser face draws any tree; **presenters** (an app's own face per template or part name, given only the tree and `act/check/open/draw`); terminal face; the terminal's loop is one `Session` shared by the real terminal and the one drawn in a page. |
| Examples | `examples/todo/`, `examples/shop/` | End to end, each with a README. The shop: `app.ts` (scenes, `SHOP_MAP`, each action declared once and spread), `http.ts`, `stdio.ts`, `presenters.ts` (a loud cream receipt that brings its own CSS), `walk.ts`, `mcp-walk.ts`. |
| The site | `site/` | `index.html` the explainer, `library.html` the library's docs, `showcase.html` every door live (the shop runs in the page), `api.html` Swagger UI answered in its page. Served for work by `node node/site.ts` (port 8788), which strips types as it serves. |

The library itself is `src/` (entries listed in `package.json` `exports` and in `README.md`); `node/` holds only the library's Node parts; `web/` the browser parts.

## 3. Decisions taken this session, with the author

All recorded in `open-questions.md` (list 2, "From the first binding") or the binding documents. The ones a new session most needs:

- **Fixed tools are the MCP binding**, not the fallback: the 2026-07-28 revision has no session and forbids a tool list that varies per connection. Tools per action come from the map, which is the same for every caller. "Pinned scenes" were dropped.
- **Sessions stay out of the protocol.** A seat is who; app state lasts; a stream is a binding's; presence is to be a named part (agreed in direction, shape to come from Vili). Open: nothing.
- **Routes (the map) are optional**, needed only for the plain API/OpenAPI and per-action MCP tools. The author rejected generic `/read`, `/act` endpoints: a program must see the app's own URLs.
- **Links in the plain form are `{href, …}`**, not ids.
- **"Scene", never "screen"** as the unit. "Screen" only for the literal display.
- **Differences are computed, never written**: an app returns the whole tree; the version is a hash of content; `since` is a version, not a date; a server keeps a few trees as a cache and answers whole when it lacks one. Explained in the explainer's "Where the differences come from".
- **The explainer**: for standards readers, manifesto-like but warm; prose left, code right; it says early that the problem is decades old and links earlier work and "what seems new"; earlier work cited from primary sources checked on 4 December 2026 (Fowler 2004, Gossman 2005, Fielding 2000/2008, Pawson 2002/2004, Siren, HAL, Hydra, CAMELEON 2003, W3C MBUI 2014, MCP Apps, A2UI, AG-UI, WebMCP, Builder.io Agent-Native (Oct 2026, the nearest), CI4A, Playwright MCP). Open questions are not shown publicly: they are intentionally unspecified or internal.

## 4. The author's preferences, learned this session

- **How to bring a decision:** decide what you are confident of and say so; bring only what you are torn on, as: the decision in one line, your pick, a runner-up, and a short trade-off table. The author answers fast when it is framed so.
- **Explain simply when asked.** The author asked once for "simpler examples": show the same thing in three short concrete cases.
- **Site style:** sans-serif everywhere; 16px the smallest text outside code (code samples may stay small); JSON and code examples one property per line; TypeScript highlighted; prose and code columns centred, prose 3/5 and code 2/5, equal margins left and right, none when the screen is narrow; one fixed header on every page (`site/bar.css`): Libretto, Library, Showcase, Spec, Code, aligned with the prose's start and the code's end. A presenter in the showcase should look loudly custom.
- **Humour is welcome** (the motto); the author disagreed with toning it down for the standards audience.
- **Commits:** this session committed after each piece of work, and the author did not object. **Pushing waits for the author's word.**
- **Tests:** never run or commit tests without the author's explicit yes; ask once per batch with the twelve-point case (see `~/.claude/CLAUDE.md`); report per-file times and counts. A hook refuses test commands that name no file. Node's reporter gives per-test times; report per-file sums and say they exclude start-up.
- **Language:** the author may write in Turkish; reply and write everything in English. Never write the author's language, location or name into a file (one test fixture had a Turkish word and was changed).

## 5. Tests

63 tests in 20 files under `test/` (helpers `helpers.ts`, `map-fixture.ts`). Thirteen files were run this session, with the author's yes, and passed: `view`, `mcp`, `server`, `check`, `reader`, `http`, `node-http`, `stdio`, `terminal`, `tools`, `map`, `plain`, `session`. The other seven (`apply`, `arguments`, `build`, `conformance`, `difference`, `json`, `path`) passed in the first session and were not run in this one; `conformance.test.ts` imports the shop, which has moved to `examples/shop/app.ts` since (the import was updated, and the type check passes, but it has not run since). **Untested:** the browser parts (face drawing, presenters, `web/terminal.ts`, showcase, Swagger page), the terminal's no-token fix, the examples' servers. The test command form is:

```bash
node --test --test-reporter=spec test/<file>.test.ts
```

`pnpm typecheck` runs four configurations (root, `test/`, `node/`, `web/`); it needs no permission. Node 26: `source ~/.nvm/nvm.sh && nvm use` first (the default Node is 20).

## 6. Running things

| Command | What |
| --- | --- |
| `node node/site.ts` | The site on http://127.0.0.1:8788 (explainer at `/`). |
| `node examples/shop/http.ts` | The shop on :8787: face (seat word `customer` or `clerk`), plain API, Swagger at `/.libretto/api`. `--plain` drops the presenter. |
| `node examples/todo/server.ts` | The to-do list on :8789; `--mcp` for a model's host. |
| `node node/terminal.ts <url> [address] [--token t]` | The terminal face. |
| `node examples/shop/stdio.ts` | The shop for a model's host. |

For the desktop app's browser pane, Vili's git-ignored `/home/gwn/proj/vili/vili/.claude/launch.json` has entries `libretto-shop` and `libretto-site` (absolute Node 26 path). Nothing in Vili's repository was changed by this work.

## 7. Vili

Vili's adoption runs in the session **"Vili: Seat Protocol"**, `local_f9c72519-e634-48d5-9e2f-12b14688a927`. Message it sparingly, and only with what it needs; quote the author's words exactly when relaying them; it changes its plan only on the author's own word.

What it reported this session (recorded in `open-questions.md`):

- The library's differences were measured on The War Room's real ticks: correct every tick, 9–29% smaller than Vili's, about 1.5× slower to make and 1.5–2× slower to apply; no blocker.
- Vili keeps, per client with no frame, a memory where the open scene's container lives (drafts, container state, back history) — more than a cache. Suggested to it: key that memory by seat and address, never by connection.
- Vili's engine now answers read, act and check itself (`seat-session.ts` in Vili); `conform` found nothing on a small app.
- For a map, Vili knows routes ahead (scene YAML) but not a scene's state schema nor most actions' signatures (run time only); nothing says an action cannot be undone.

It was told about the spec's 6.6 and the reader's API changes (`Reader` takes an optional view; `Seen` unchanged).

## 8. Open, in rough order

1. **Names and publishing**: the npm package name (the author will decide in conversation), the licence, the GitHub address. Then the header's "Code" link (now `../README.md`) points at GitHub, and the library page's "take it from the repository" note changes. Push only on the author's word.
2. **WebMCP in a real browser**: the author has Chrome; it needs WebMCP enabled (`chrome://flags`, search "WebMCP"; or an origin-trial token). Then run the face's tools for real (Claude in Chrome can drive it).
3. **Tests** for what is untested (section 5), asked for in one batch.
4. **A Python SDK** later; JavaScript is enough for now.
5. Known small things: the showcase's log names a WebMCP act "Face"; CORS for a face on another origin; calling off a held read; MCP over HTTP; the browser face redraws the whole page per change; a scene's words (titles, formats) wait for a state schema; the showcase's grid does not line up with the header the way the explainer's does.
6. From the first handover, still standing: a reader of a scene's schema (B1), the floor in a talk (B6), an answer of nothing (B13), the presence part's shape, all waiting for Vili.

## 9. Read, in this order

1. `README.md`
2. `site/index.html` (the explainer) and `site/library.html` in a browser: `node node/site.ts`.
3. `spec.md`, then `open-questions.md`.
4. `bindings/http.md`, `bindings/mcp.md`, `bindings/webmcp.md`.
5. `examples/todo/` and `examples/shop/` with their READMEs.
6. `src/types.ts`, `src/server.ts`, `src/map.ts`, `src/plain.ts`, `src/mcp.ts`, `web/face.ts`.

## 10. A first step

Tell the author you have taken over and what you read. Ask what to take up first, offering section 8's first two items.
