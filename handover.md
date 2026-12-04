# Handover: the whole of the Libretto work

4 December 2026, third handover. For a fresh session that takes over everything. The session that wrote this did the work from the second handover (commit `226c2ae`, in git history) to here: 26 more commits, 58 on `main`. You have none of its conversation. Read this note, then the files it names, before you write anything.

## 1. Start here: three open items

The author's instruction for you, in their words: "a fresh session which should start by fixing all the 3 open items". They are these, in this order.

1. **Two test files not re-run since code they cover changed.** `test/stdio.test.ts` (`node/stdio.ts` gained `startProgram`) and `test/node-http.test.ts` (it goes through the HTTP binding, where `at` moved to `Libretto-At`). The author's instruction above covers running these two. Run each by file and report per-file counts and times. If one fails, find out why; a fix that changes or adds an assertion still needs the author's yes with the twelve-point case (section 5).

   ```bash
   node --test --test-reporter=spec test/stdio.test.ts
   ```

   ```bash
   node --test --test-reporter=spec test/node-http.test.ts
   ```

2. **Twelve open problems in the HTTP binding and the specification.** They are items 2 to 13 of the first table in [prior-art.md](prior-art.md), section 6 ("Defects and unstated rules"), each with its evidence and what to do. Item 1 (`If-Match`) is done. In short:
   - 2: a difference answered with the scene's entity tag can be cached as the scene. Also: the plain form and Libretto's form at one address share one entity tag.
   - 3: a browser's `EventSource` cannot send `Libretto-Since`, `Libretto-Part`, `Libretto-Last`.
   - 4: `Idempotency-Key` is written bare where its draft wants a quoted string, and two cases are undefined.
   - 5: a static description (the map, the tools made from it) tells every reader what exists.
   - 6: a version made from content can recur (A, B, A), which matters for `at`.
   - 7: a reader of one part can have its `since` age out of the cache while its part did not change.
   - 8: held reads have no jitter, back-off or overload rule.
   - 9: what a stream says when a seat's permission ends mid-stream is implied, not stated.
   - 10: `busy` clearing does not move the version.
   - 11: `move` needs conformance cases (moved and changed in one difference, and others).
   - 12: three small rules are missing (an unknown kind of change; an act's changes that start from a version the seat has passed; no consistency across scenes).
   - 13: standard pieces the binding could use (`Preference-Applied`, `428`, HTTP QUERY).

   Most are sentences in `bindings/http.md` or `spec.md`; a few are code in `src/http.ts`, `node/http.ts`, `src/server.ts`. Decide what you are confident of and say so; bring the author only what you are torn on (section 4). Several will need new tests or changed assertions: ask once, in one batch, with the case. Record each outcome in `open-questions.md` ("From the review of earlier work") and mark it done in `prior-art.md` section 6.

3. **The review is not in the site's header.** `prior-art.md` is shown at `site/spec.html?doc=prior-art.md` and reached from the Spec page's list and from links in the explainer and the compare page. The header is Libretto, Library, Showcase, Compare, Spec, Code, the same on five pages (`index`, `library`, `showcase`, `compare`, `spec`), with `aria-current="page"` on the page one is on. Add the review to it on every page. Know that at phone width (375px) the header already wraps onto a second row; a sixth link makes that worse, so pick a short label and check it at that width. When `spec.html` shows the review, the new link is the current one, not Spec (`site/spec.ts` sets the document; the header is static HTML, so this needs a line of script).

## 2. What this is

The author builds Vili, a closed-source platform of apps. Libretto is Vili's idea as an open protocol: "protocols, not platforms". The unit is the **scene**: what one reader is shown at one address at one moment, as one JSON tree of state and actions, an action that cannot be done now saying why (`off`). Every door is made from it: a person's face, a terminal, a model (the Model Context Protocol, WebMCP), a program (HTTP, a plain API with OpenAPI).

Motto, the author's: **"One scene to rule them all, and in JSON bind them."**

"Libretto" is a working name. The npm name, the licence and the GitHub address are not chosen.

## 3. Where things stand

Everything is committed on `main`; the working tree is clean. **Nothing is pushed.** No licence, package private.

| Area | Where | State |
| --- | --- | --- |
| The spec | `spec.md` | Version 0. Unchanged this session. |
| Decisions | `open-questions.md` | The record of every decision. Keep it true. |
| The review | `prior-art.md` | New. Whether an existing technology would have done (no; Restful Objects, OData and Dialup come close), 74 technologies side by side, why earlier attempts stayed small, adoption, what Libretto takes from it. Its working notes and full report are on disk in `research_notes/` and `reports/`, ignored by git. |
| HTTP binding | `bindings/http.md`, `src/http.ts`, `node/http.ts` | **Libretto has no server of its own.** `handler(server, options)` is a request listener for Node's `createServer`. Entry `libretto/http`: under Node it is `node/http.ts` (the handler, and the pure binding re-exported); elsewhere `src/http.ts`. `at` travels as `Libretto-At`; `If-Match` has HTTP's strict meaning (412 `stale`), in the plain API too. |
| MCP binding | `bindings/mcp.md`, `src/mcp.ts`, `src/mcp-reader.ts`, `node/stdio.ts` | Server half as before, plus: an app can ask the person a question mid-call (`asking`, `ask`, section 7a), in both eras of the protocol; and the reader's half, `mcpSeated` (`libretto/mcp-reader`, section 7b). `libretto/stdio` has `serveStdio` and `startProgram`. |
| Terminal | `node/terminal.ts`, `src/terminal.ts`, `src/session.ts` | Also `--mcp "<command>"`: starts an MCP server as a program and is a person's terminal on it; questions are asked in the terminal (`answerQuestion`). Confirmed against Vili by Vili's session. |
| Examples | `examples/todo/`, `examples/shop/`, `examples/react/` | New: `examples/react`, a Vite and React client of the shop with its own `package.json`: `useScene` over `Reader`, `LibrettoProvider`, and `src/door.tsx` for the showcase (`pnpm build` writes `dist/`, not committed). |
| The site | `site/` | `index.html` the explainer (section 2 says what a scene changes; sections 6 and 7 corrected from the review); `compare.html` Libretto beside REST, GraphQL and today's habits; `library.html` (guide, and a placeholder "Code reference", left empty on purpose); `showcase.html` (tabs Web, Terminal, REST, MCP, WebMCP; Web has a switch: default face, custom presenter, React; content left, code right; the app's code behind a button); `spec.html` (draws `spec.md` and the other documents from their Markdown, `?doc=`; renderer `site/markdown.ts`); `api.html`. Highlighter `site/highlight.ts`. |

## 4. The author's preferences

Those of the second handover stand; read them in `git show 226c2ae:handover.md`, section 4. Added or sharpened this session:

- **Bringing a decision:** decide what you are confident of and say so; bring only what you are torn on, as one line, your pick, a runner-up, and a short trade-off table.
- **Honesty over advocacy.** The author asked whether anything already does what Libretto does, and wanted the explainer corrected where it overclaimed. Do not present a part as new that is not.
- **Samples on the site are server-side code as a developer would write it:** Node's own `createServer`, never a server "from Libretto"; every name a sample uses is shown where it comes from.
- **Site style:** sans-serif; 16px the smallest text outside code; code one property a line and highlighted; prose three fifths, code two; one header on every page with the current page in blue; "scene", never "screen".
- **Commits** after each piece of work. **Pushing waits for the author's word.**
- **Writing:** everything in the repository, and every reply, is in English. Nothing about the author (name, place, language) goes into a file.

## 5. Tests

66 tests in 21 files under `test/`. All 63 that existed passed in a full run this session; since then four files were re-run and pass (`http`, `plain`, `mcp-reader`, `terminal`), and two were not (item 1 above).

**Never commit a new test, a new case, a changed assertion or a removed test without the author's explicit yes in chat,** asked once per batch with the twelve-point case in the author's global instructions. Running tests also waits for the author's word, by file. Report per-file counts and times, summed per test from Node's reporter, and say they leave out start-up.

`pnpm typecheck` needs no permission. Node 26 is needed: `nvm use 26` (there is no `.nvmrc`, and the default Node is older).

Tried by hand only, with no test: `startProgram` and the terminal over MCP, the browser parts, the showcase, the React example, the spec page.

## 6. Running things

| Command | What |
| --- | --- |
| `node node/site.ts` | The site on port 8788. |
| `node examples/shop/http.ts` | The shop on port 8787. |
| `node examples/todo/server.ts` | The to-do list on port 8789; `--mcp` for a model's host. |
| `node node/terminal.ts <url> [address] [--token t]` | The terminal face over HTTP. |
| `node node/terminal.ts --mcp "node examples/shop/stdio.ts" /orders/42` | The terminal face over MCP. |
| `cd examples/react && pnpm install && pnpm dev` | The React client on port 5173 (needs the shop running). `pnpm build` for the showcase's React door. |

Servers started by the last session may still be running on those ports.

## 7. Vili

Vili's adoption runs in the session named "Vili: Seat Protocol II". Message it sparingly, only with what it needs; quote the author's words exactly when relaying; it changes its plan only on the author's own word.

- Its `vili preview agent` is an MCP server over stdio built on `libretto/mcp` and `libretto/stdio`. It uses `asking` for its questions, and treats "input required" under revision 2026-07-28 as "cannot ask", since its engine raises questions outside any one call.
- Vili speaks no HTTP binding, so the `Libretto-At` change touched nothing of its own.
- Vili is removing its own terminal for a person; Libretto's terminal over MCP takes its place.

## 8. Open, after the three items

1. **Names and publishing**: the npm name, the licence, the GitHub address. Then the header's "Code" link (now `../README.md`) points at GitHub.
2. **From the review** (`prior-art.md` sections 5 and 6): seven views that contradict a choice Libretto made, each owed an answer in the rationale; twenty ideas to borrow. The two it rates highest for adoption: ship the generic face as an MCP App, and publish a benchmark (the same app as scenes, as a tool list, and through a browser agent). None is started or agreed.
3. **WebMCP in a real browser**, still untried.
4. **Verb hints for the plain API** (`GET` for an action whose `effect` is `read`; an optional verb in the map): discussed, not decided.
5. **A lighter path in `Reader`**: after an act, the read it was holding comes back from an old version and the scene is read whole.
6. Known small things: the showcase's React tab needs `pnpm build` on a fresh clone; the README's status line says "one example app" (there are three); the wide table in `prior-art.md` has no sticky header row.
7. From earlier handovers, still standing: a reader of a scene's schema (B1), the floor in a talk (B6), an answer of nothing (B13), the presence part's shape; a Python SDK later.

## 9. Read, in this order

1. `README.md`
2. `prior-art.md`, sections 1, 3 and 6.
3. `bindings/http.md`, then `spec.md` sections 5 and 6, then `open-questions.md`.
4. `site/index.html` and `site/compare.html` in a browser: `node node/site.ts`.
5. `src/http.ts`, `node/http.ts`, `src/server.ts`; then `src/mcp.ts`, `src/mcp-reader.ts`.

## 10. A first step

Tell the author you have taken over and what you read. Then do the three items of section 1, in order.
