# Handover: the Model Context Protocol binding

4 December 2026. For a session that starts fresh on the binding, with none of the conversation that came before. Read this note, then the files it names, before you write anything.

## Where things stand

- **The repository** is `/home/gwn/proj/vili/libretto`, on `main`, at commit `6f073bd`. Nothing is pushed. The package is `libretto`, version `0.1.0`, private, with no licence and no dependency.
- **The spec** (`spec.md`, working draft, version 0) is accepted by the author. `open-questions.md` lists what is decided, what was adopted, and what is left for a later version.
- **The reference library** (`src/`) was built from the spec's text alone by a session that has since been archived. `findings.md` is what it met; every finding is answered in the spec. Its 25 tests in ten files passed on 4 December 2026.
- **Vili,** the author's platform of apps, is adopting the library now in place of its own code. That work is in another session (id `local_f9c72519-e634-48d5-9e2f-12b14688a927`, "Vili: Seat Protocol"). What Vili needs of the library is in `library-requirements.md`, and it binds every part of the library, the binding included.
- **Section 8 of the spec** names three bindings and defines none. This one is the first.

## Why this binding comes first

The claim the protocol is published on is that an app written once is used by a person, a model and a program alike. The Model Context Protocol is how a model reaches it, so without this binding there is nothing to show. An explainer for readers who work on standards is to be published with a running example, and this binding is that example's main part.

Vili's first adoption does not need the binding, so nothing waits on you. Vili has said it will take the bindings once they exist.

## What to build

1. **A binding document,** `bindings/mcp.md`, in the spec's own manner: how read, act and check (spec 6) travel over the Model Context Protocol. It is a document of its own (spec 8). It does not change `spec.md`.
2. **The binding in the library,** as an entry of its own. It is built on the three functions of a server (`src/types.ts`, and requirement 1 in `library-requirements.md`) and on nothing else: it holds no app's state and makes no versions.
3. **A read of one part of a large scene,** designed here and proposed for the spec (see "The one piece of the spec to design" below).
4. **The example app** (`examples/shop`) reached through the binding, from a script, and then from a real host if the author wants to try one.

## What is already settled for this binding

Each of these was agreed with the author in direction, or adopted, and is recorded in `open-questions.md`. Build on them; do not reopen them without a reason you can show.

- **An action is a tool.** Its `input` is the tool's input schema, its `description` the tool's, its `output` the tool's output schema.
- **An action in a row is one tool for its list,** the row's `id` an argument. The tool's name is made from the path without its row ids. The path, as a sequence of steps, stays the action's true name.
- **A fallback of three fixed tools** (open, read, act), with the actions listed in what a read answers, for a host that cannot take a list of tools that changes as scenes do.
- **A read that waits is what wakes a model.** A notification does not give a model a turn; a tool call that is held does. `wait` and `settled` (spec 6.1, 6.4) are that call.
- **An action's answer says it was taken, and its effects may land later.** `busy` says more is coming. A model that acted and wants the outcome reads with `settled`.
- **A refusal is an answer, not an error:** the app's sentence, a code, and issues by argument (spec 6.3).
- **`effect`** (`read`, `destroy`) is for a host that asks a person before a model acts. The Model Context Protocol has hints of its own for this; map onto them.
- **Arguments a face can draw** (spec 3.4) already follow the forms that protocol lets a server ask a person to fill, as its draft stood on 4 December 2026.

## What is open, and yours to work out

Bring each to the author with a recommendation. Decide alone only what is plainly a detail.

1. **A tool's name.** A key may use the letters of any script (spec 3.2); a tool's name is a short string of plain letters, digits, `_`, `-` and `.`. Say how a key that does not fit is written, and how two paths that would give one name are told apart.
2. **A list of tools that changes.** Every scene has its own actions. Either the list changes as the model moves, and the server says so, or the three fixed tools carry everything. Find out what real hosts do with a changed list before choosing a default. This is the question most likely to decide the binding's shape.
3. **Where a model reads the state.** As a tool's answer, as a resource, or both. A tool's answer is what a model is sure to see.
4. **What an answer's text is.** A tool's answer has text for the model and may have structured content for a program. The author decided that every seat gets one form, JSON, so both are the tree as JSON; say whether the text is the whole tree or the difference since the model last read.
5. **How a version is kept for a model.** The reader keeps its version (spec 6.1). A model does not reliably carry a token between calls. The binding may keep it for the connection, which is a cache and not the app's state.
6. **Who the seat is.** Every request is made as one seat, and the protocol does not say how a seat proves who it is (spec 1). Say how a connection becomes a seat here.
7. **Rows that differ.** One tool for a list's action assumes its rows offer the same action with the same arguments. Say what happens where they do not, and where the list is empty, when no row is there to show the action at all.
8. **An action that is off.** Whether it is listed as a tool with its `off` sentence in the description, or left out. The spec's point is that a seat sees what could be done and why not now.

## The one piece of the spec to design

A host caps what one tool's answer may hold, so a long talk read whole will be cut by the host. The spec names "a read of one part" and does not define it (spec 6.6, and B4 in `open-questions.md`). It is to be designed with this binding, because building the binding is what shows the real limit.

What is agreed in direction: a read may name a path and is answered by that part, and a long list is given by its count and its last rows, the rest read on request. What is open: how a shortened list is written, and what a difference means for rows the reader was never sent.

Write the design as a proposal, with what you measured or saw of a host's limits. The author decides, and then it goes into `spec.md`.

## Rules that bind you

**The library's** (`library-requirements.md`): no dependency of its own; nothing from Node's built-ins or the DOM in `src`; no code made at run time; each part an entry that imports only what it uses; plain JSON values throughout; TypeScript that Node runs by stripping types, with `.ts` in imports. Whatever a transport needs of Node belongs in an entry of its own that the rest never imports. If the binding seems to need a package, stop and ask before adding one.

**The author's:**

- Never run a test, and never commit a new test, without the author's explicit yes. Ask once, with every command and file and the case for each test. An earlier yes covers only what it listed.
- Commit only when the author asks. Nothing is pushed or published.
- A type check or a build that runs no tests needs no permission: `pnpm typecheck`.
- A hook refuses a test command that names no test file. Name the files, or ask the author for a wider run.
- Write in English, in plain full sentences, as `spec.md` is written. Never write the author's name, language or location into a file.
- "Libretto" is a working name only, and no licence is chosen. Add neither a licence file nor a licence field.
- Vili is closed source. The README names Vili as where the design comes from; no path into Vili's code goes into any file here.

**About the Model Context Protocol itself:** read its current specification before you write to it. What this note and `open-questions.md` say of it was read or recalled on 4 December 2026, and it changes. In particular, check how tools are named, what a tool's answer may hold, how a changed list of tools is told, and what its newest revision says of long-running calls.

## Who to talk to

- **The author** decides. Questions about what to build go to them.
- **The Vili session** (`local_f9c72519-e634-48d5-9e2f-12b14688a927`) is adopting the library and may send findings. Where it reports that the library or the spec does not fit, the fix belongs here, in the library or the spec, not in Vili. It also knows how a model's seat reads a scene in Vili today, which is the nearest thing to this binding that exists.
- **The spec** is yours now. The session that wrote it ends with this note. Change `spec.md` only for a gap a finding shows, record the change in `open-questions.md`, and say so in your report.

## Read, in this order

1. `README.md`
2. `spec.md`, whole. Sections 6 and 8 most of all.
3. `open-questions.md`: list 3 (left for a later version) and list 5 (work to do).
4. `library-requirements.md`
5. `findings.md`, section 0 and group 1.
6. `src/types.ts`, `src/server.ts`, `src/reader.ts`, `src/conformance.ts`, then `examples/shop`.

## A first step

Write `bindings/mcp.md` as a draft that answers the eight open points with a recommendation each, and show it to the author before building. The second open point, a list of tools that changes, is worth a small trial against a real host first, since the rest follows from it.
