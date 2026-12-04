# Handover: the whole of the Libretto work

4 December 2026. For a session that takes over everything: the spec, the library, the bindings, the explainer, and the dealings with Vili. The session that did the work so far is archived after this note, and you have none of its conversation. Read this note, then the files it names, before you write anything.

Your first piece of work is the Model Context Protocol binding (section 6). The rest of the note is what you need to own the project.

## 1. What this is, and why it exists

The author builds Vili, a closed-source platform of apps. In Vili an app's screen is described once, as what it shows and what can be done, and every client reads that one description: a browser, a terminal, a test, a model. The author saw that this way of writing an app is worth more than the platform it grew in, and wants it to be a protocol that anyone can use without being tied to Vili. Their words for the stance: protocols, not platforms.

The problem it answers is old. An app has had two doors, a screen for people and an API for programs, and the two drift apart. Models are a third consumer, and the Model Context Protocol fills for them the place an API fills for programs, with the same drift. The aim is one description from which every door is made at no extra cost: a person's face, a model's tools, a program's API.

Libretto is that protocol. The name is a working name only (section 9).

## 2. Where things stand

- **The repository** is `/home/gwn/proj/vili/libretto`, on `main`. Nothing is pushed. The package is `libretto`, version `0.1.0`, private, with no licence and no dependency.
- **The spec** (`spec.md`, working draft, version 0) is accepted by the author. It defines a data model, its JSON encoding, differences, three requests (read, act, check) and five named parts.
- **`open-questions.md`** is the record of every decision: what the author decided, what was adopted on their instruction, what is left for a later version, and the work to do. Keep it true. A change to the spec without an entry there is lost.
- **The reference library** (`src/`, 14 files) was built from the spec's text alone by a session that is now archived. **`findings.md`** is what it met, and every finding is answered in the spec. Its 25 tests in ten files passed on 4 December 2026.
- **`library-requirements.md`** is what Vili needs of the library to take it as a dependency. It binds every part of the library.
- **Vili is adopting the library now** (section 5). Its findings will come to you.

Two late fixes in the library have no test of their own: the check reports an action whose `off` is an empty string, and a refusal at an address that has moved carries `moved`. Each would be one more case in `test/check.test.ts` and `test/server.test.ts`, and each needs the author's yes first.

## 3. How the design came to be what it is

You will be asked why. These are the turns that are not obvious from the text.

- **The unit is the screen,** not the action and not the data. A list of tools gives a model verbs with no sense of where it is. A screen gives a person and a model the same thing: what is so, what can be done here, and why something cannot be done now.
- **A model is nearer to a person than to a program.** A program is written ahead by someone who read the documents. A model arrives at run time and decides what to do next, as a person does. That is why the description is of a screen.
- **The format is the seat's tree.** It was designed in Vili on 4 December 2026 for seats filled by a person, a model or code: one tree, state and actions together, an action named by its path, names that add no mechanism. The author chose it as Libretto's format.
- **One read serves a single request and a live session.** A read names the version the reader holds. The session is the reader's to keep, and what a server keeps is a cache. The author wanted the live session as a first-class thing, and this is how it is one without a second mechanism.
- **Every seat reads JSON.** A text notation for models was built in Vili and dropped the same day: it was no smaller, nothing could parse it, and a standard would have had to define it.
- **JSON only, for now.** CBOR and MessagePack were measured on real game views: JSON was the fastest wherever it was timed, and binary's saving in size went away once compressed.
- **The first draft was reviewed against Vili's engine** and three rules broke; then the library was built from the text and eleven more gaps showed. Both rounds are why the spec is as careful as it is about small things. Expect a third round from Vili's adoption.

One claim made early and since corrected: a person and a model do not read "the same lines". They read the same tree and the same actions. Text for a person is a face drawn from the tree.

## 4. What is decided, and what is not

`open-questions.md` has all of it. The points you most need in your head:

**Decided or adopted:** the `$` key and its escape; a group as an ordered map, but a key that reads as a whole number has no place to keep; five kinds of change (`set`, `remove`, `insert`, `append`, `move`) with `before`; rows named by `id` only where a list holds an action or the server chooses; `busy` on an answer and `settled` on a read; a check as part of version 0; an action's `output` and `effect`; the talk as `lines`, `open`, `say`, `cards`, `error`, with a line's `status`, `only` and `ai`.

**Left for a later version, each with what settles it:**

- **A description of the whole app** (a manifest). The author wants more discussion before it enters any plan. Do not build it. Trying the bindings is what will show whether it is needed.
- **A read of one part of a large scene.** Yours to design with the first binding (section 6).
- **The floor in a talk,** and **an answer of nothing.** Both wait for Vili, which has to settle its own side first.
- **Where a part's words go** (a title, a format, a translation): in a JSON Schema of the scene's state, never beside a value. How a reader is given that schema is open until a face is drawn for a person from the tree alone.

**The author's standing instruction on open questions:** adopt the answer you are confident of, record it, and bring them only what you are torn on.

## 5. Vili, and the session that adopts the library

Vili's work is in the session "Vili: Seat Protocol", id `local_f9c72519-e634-48d5-9e2f-12b14688a927`. It was told on 4 December 2026 that the library is delivered at commit `6f073bd`, and it has started.

- **What it takes:** the tree's types, the JSON writer and reader, applying a difference, the pass that compares rows by `id`, the reader's client, and later the bindings.
- **What it keeps:** versions, waits, and who may see what; its own walk that makes a game world's difference at every tick, until the library's is measured against it; and what it sends to another device under a signature.
- **What was asked of it:** where the library or the spec does not fit Vili, it writes what it met and sends it here, and does not patch around it in Vili. So expect findings, and treat each as the review rounds were treated: fix the library or the spec, record it, tell it what changed.
- **The author does not want the same thing built twice.** That is why the library exists and why Vili waits for it. Before you build something Vili already has, read Vili's and start from it.
- **Message it sparingly.** The author once told this side to stop messaging it while work here was unfinished. Send it what it needs to adopt, and answers to what it asks.
- **It changes its plan only on the author's own word.** A relay from you is not that. When you pass on something the author said, quote their words exactly.

Vili's code is closed source. You may read it to learn and to reuse, since the author allows that, and nothing of it is named by path in any file of this repository. The work that matters is on a branch of Vili's repository called `hot-cold`; the Vili session can tell you where.

## 6. First: the Model Context Protocol binding

### Why first

An app written once and used by a person, a model and a program is the claim. The Model Context Protocol is how a model reaches it, so without this binding there is nothing to show. Nothing in Vili waits on it.

### What to build

1. **A binding document,** `bindings/mcp.md`, in the spec's own manner: how read, act and check travel over that protocol. It is a document of its own (spec 8).
2. **The binding in the library,** as an entry of its own, built on the three functions of a server (`src/types.ts`, requirement 1) and nothing else. It holds no app's state and makes no versions.
3. **A read of one part of a large scene,** designed here and proposed for the spec.
4. **The example app** (`examples/shop`) reached through the binding from a script, and then from a real host if the author wants to try one.

### Already settled for it

- **An action is a tool:** its `input` the tool's schema, its `description` the tool's, its `output` the tool's output schema.
- **An action in a row is one tool for its list,** the row's `id` an argument. The tool's name comes from the path without its row ids. The path stays the action's true name.
- **Three fixed tools** (open, read, act) are the fallback for a host that cannot take a list of tools that changes.
- **A read that waits is what wakes a model.** A notification does not give a model a turn.
- **An action's answer says it was taken, and its effects may land later.** A model that wants the outcome reads with `settled`.
- **A refusal is an answer:** the app's sentence, a code, issues by argument.
- **`effect`** maps onto that protocol's own hints for a host that asks a person first.

### Open, and yours to bring to the author with a recommendation

1. **A tool's name.** A key may use any script; a tool's name is a short string of plain characters. How a key that does not fit is written, and how two paths that give one name are told apart.
2. **A list of tools that changes.** Find out what real hosts do with one before choosing a default. This is the point most likely to decide the binding's shape.
3. **Where a model reads the state:** a tool's answer, a resource, or both.
4. **What an answer's text is:** the whole tree, or the difference since the model last read.
5. **How a version is kept for a model,** which does not reliably carry a token between calls.
6. **Who the seat is:** how a connection becomes one.
7. **Rows that differ, and an empty list,** where no row is there to show an action.
8. **An action that is off:** listed with its sentence, or left out.

### The read of one part

A host caps what one tool's answer may hold, so a long talk read whole is cut. Agreed in direction: a read names a path and is answered by that part, and a long list is given by its count and its last rows. Open: how a shortened list is written, and what a difference means for rows the reader was never sent. Write it as a proposal with what you saw of a host's limits. The author decides, and then it goes into the spec.

### Before you write to that protocol

Read its current specification. What this repository says of it was read or recalled on 4 December 2026, and it changes. Check how tools are named, what a tool's answer may hold, how a changed list of tools is told, and what its newest revision says of calls that run long.

## 7. After the binding

In the order agreed with the author, which they may change:

1. **The HTTP binding:** an address as a resource, a read as a `GET`, an act as a `POST`, a refusal as a problem document, and an API document made from it if a manifest comes.
2. **A face that draws a scene for a person from the tree alone.** Nothing like it exists over the wire: Vili's browser draws from the app's live objects, not from the tree. It is the proof of the first door, and it settles how a reader gets a scene's schema.
3. **The WebMCP binding,** last. That standard was a draft in early preview in 2026 and its API name was changing.
4. **The explainer** (section 8), published with the running example.
5. **Vili's two example games in the library.** This was to come before the spec was called done. Vili's adoption stands in for it. Ask the author before spending time on it.

## 8. The explainer, and the audience

The author's aim is a standard, and the first audience is people who work on standards, not app developers and not investors. Their reason: those readers give the best criticism, and if they find it sound, developers follow. The author called it a test.

So the first public text is an **explainer** in the form those readers know: the problem, goals, non-goals, the proposal, alternatives considered, earlier work, open questions. It is published with running code.

**What the survey of earlier work found** (done on 4 December 2026; check anything you cite again):

- *Old ideas:* the Presentation Model and MVVM (a view's state apart from its drawing, never enforced); Naked Objects and Apache Causeway (the nearest in spirit: one model drawn for people and served to machines, and it failed with people because every app looked alike); hypermedia and HATEOAS (state with the actions available now, for a generic client that never came); model-based UI (CAMELEON, UsiXML).
- *Hypermedia formats:* Siren, HAL-FORMS, Hydra. Siren's shape is close to a scene. None has a contract for drawing, a reason for an action that is off, differences, or a model's door. Readers will raise these at once.
- *The agent years:* MCP Apps (a person's UI put inside a model's chat, the other direction); A2UI from Google (a model makes UI for a person); AG-UI (events between an agent and a front end); WebMCP (a page registers tools beside its UI, which the author then keeps in step by hand, the very drift this removes; its declarative form makes tools from HTML forms, and readers will say HTML is already the one description); Agent-Native from Builder.io (the nearest project today: one action behind a button, a tool, an endpoint and a command, but the unit is the action and the UI is still written by hand); CI4A (components wrapped as tools); the accessibility tree as what browser agents read.

**What seems new,** and what the explainer should claim: the unit is the screen; every seat reads one tree; an action that cannot be done now says why; and what a person's own face can do is held to the tree by the build, where Naked Objects got the same by forbidding a face of one's own. The last is Vili's doing and not the protocol's, so say it with care.

**What a reader will push on:** why not JSON Patch (spec 5.5 answers); an ordered map in JSON; rich interaction that a tree does not describe (dragging, a canvas, a game), where the honest answer is that the protocol stops there; and one implementation inside one platform, which is why the library and a second app matter.

## 9. What is not chosen yet

- **The public name.** "Libretto" is already an open-source toolkit for browser automation with AI agents. It stays the working name, and another is chosen before anything is published.
- **The licence.** Decided later. Add no licence file and no licence field.
- **A media type,** once there is a name.

Nothing is published or pushed until the author says so.

## 10. Rules that bind you

**The library's** (`library-requirements.md`): no dependency of its own; nothing from Node's built-ins or the DOM in `src`; no code made at run time; each part an entry that imports only what it uses; plain JSON values throughout; TypeScript that Node runs by stripping types, with `.ts` in imports. Whatever a transport needs of Node belongs in an entry of its own that the rest never imports. If something seems to need a package, ask before adding one.

**The author's:**

- Never run a test, and never commit a new test or change one, without the author's explicit yes. Ask once, with every command and file and the case for each test. A yes covers only what it listed. After a run, report the times and the counts.
- A hook refuses a test command that names no test file. Name the files, or ask the author for a wider run.
- A type check or a build that runs no tests needs no permission: `pnpm typecheck`.
- Commit only when the author asks. Nothing is pushed.
- Write in English, in plain full sentences, as `spec.md` is written, whatever language the author writes to you in. Never write the author's name, language or location into a file.
- Report what you did not check as plainly as what you did. The author acts on your reports.

## 11. Read, in this order

1. `README.md`
2. `spec.md`, whole.
3. `open-questions.md`, whole.
4. `library-requirements.md`
5. `findings.md`: section 0, then group 1.
6. `src/types.ts`, `src/server.ts`, `src/reader.ts`, `src/conformance.ts`, then `examples/shop`.

## 12. A first step

Tell the author you have taken over and what you read. Then write `bindings/mcp.md` as a draft that answers the eight open points with a recommendation each, and show it to them before building. The second point, a list of tools that changes, is worth a small trial against a real host first, since the rest follows from it.
