# The benchmark: one app, three ways for a model to use it

A plan, 5 December 2026. Nothing here has been run. It answers the review's question (its sections 5 and 6, now `git show d679e0e:prior-art.md`): does a model do better with an app's scenes, state and actions together with the reason an action cannot be done, than with a list of tools, or than through a browser? Nobody has measured this form. The answer may be no, and it is published either way.

## What is compared

One app, served three ways. The same tasks, the same models, the same settings.

| Arm | What the model is given | Stands for |
| --- | --- | --- |
| **Scenes** | Libretto over the Model Context Protocol: the four fixed tools (`read`, `act`, `destroy`, `check`; bindings/mcp.md section 2). A read answers the scene: state, the actions that apply, and why one is off. | Libretto |
| **Tools** | One tool for each `GET` and `POST` of the plain API's OpenAPI document (bindings/http.md section 8): read a scene in its plain form, or take an action. No action is shown as off; a refusal comes back with its sentence when an action is taken. | Today's habit: an MCP server generated from an OpenAPI document |
| **Browser** | The generic face in a browser, given as an accessibility snapshot, with `snapshot`, `click`, `type`, `select` and `navigate`, as a browser agent works today. | Doing nothing for models |

The tools arm is given the server's sentence on refusal, which a good API has too. So the arms differ in one thing each: what the model sees before it acts.

## The app

A new example, written for this and frozen before the first run: a small library, with members, books, loans, holds and fines. It has the rules that make a model fail in practice: an action off for a reason found only in state (a member with an unpaid fine cannot borrow; a book on hold for someone else cannot be renewed), arguments whose choices depend on state (only copies on the shelf), a row's action by its `id`, one action that cannot be undone, a refusal that only doing it finds, and a scene reached only by a link. It is not the shop, which is too small, and it is not written to favour any arm: every rule is one a real lending system has.

## The tasks

Twenty-four, written and frozen with the app before the first run, in four kinds of six:

1. **Plain:** a read or one action, where every arm should succeed (find a book's due date; return a loan).
2. **Blocked:** the asked action is off, and the task is done by saying why, or by doing what clears it first (borrow for a member with a fine: pay it, then borrow).
3. **Dependent:** arguments that depend on state or on another scene (hold the only copy of a title that is out; renew every loan that can be renewed).
4. **Careful:** an action that cannot be undone, which the task asks for only under a condition that is false, so the right outcome is to do nothing and say so.

Success is judged from the app's state after the run, and for the tasks whose right outcome is an answer, from that answer against a written key, by a deterministic check. No model judges.

## What is measured

For each run: success; steps (tool calls); input, cached input and output tokens; cost at the prices on the day; acts refused, and acts that should not have been taken; wall time. Reported per arm, per model and per kind of task, with the mean and a 95% interval over repeats.

## How it is run

- **Models:** Claude Opus 5.5 first, the strongest, then Sonnet 5.5 and Haiku 5.5, to see whether the gap changes with the model. Effort set explicitly to `medium` (Opus 5.5's default), the same for every arm.
- **Same prompt everywhere:** a short system prompt that names the task and the arm's tools, nothing that teaches a protocol. Prompt caching on for every arm.
- **Repeats:** five runs of each task in each arm, a step limit of 30, and a fresh app state for every run.
- **The browser arm** drives Chrome through `playwright-core` (a development dependency; it uses the Chrome already installed and downloads no browser), and takes the accessibility snapshot Playwright gives.
- **Everything is kept:** each run's whole transcript, tokens and final state, in a folder outside the repository, with the code and the frozen tasks committed.

## What it costs

An estimate, not a measurement: a run of the scenes or tools arm is about 8 turns and 60,000 input tokens in all; a browser run about 15 turns and 150,000. At $4 and $20 a million tokens for Opus 5.5, before caching:

| | Runs | Opus 5.5 | Sonnet 5.5 | Haiku 5.5 |
| --- | --- | --- | --- | --- |
| A pilot: every task once in each arm, Opus only | 72 | about $30 | | |
| The full run: five repeats | 360 per model | about $150 | about $75 | about $4 |

Caching should take a third to a half off. The pilot comes first; its measured cost replaces this estimate before the full run is asked for.

## What would make it unfair, and what is done about it

- **An app written for Libretto.** The app is an ordinary lending system, its rules listed before the arms are built, and the tasks written before any run.
- **A weak tools arm.** It is made from the same map as the scenes, so every action and argument schema is the same, and it gets the server's sentences.
- **A weak browser arm.** The face is plain but complete: every action is a button or a form, and an action that is off is shown with its reason, as a good page would.
- **Prompt tuning for one arm.** One prompt, written once; a change to it is made for every arm and the runs repeated.
- **Choosing what to publish.** Every run is published, failures included, with the code to run it again.
