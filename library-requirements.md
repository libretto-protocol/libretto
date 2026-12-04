# What the first adopter needs of the library

4 December 2026. For the reference library of [spec.md](spec.md).

Vili means to take the library as a dependency in place of its own code, and to wait for it instead of building the same thing twice. The author decided both. This note says what the library has to be for that to work. The list comes from Vili's side, read from its engine; where something was not measured, it says so.

## 1. Its shape: a server is three functions

A server is three functions, each called as one seat: read, act and check (spec 6). The reader's client and every binding are built on those three and on nothing else.

The library does not hold an app's state, does not make versions, does not decide how long a read waits, and does not decide what a seat may see. An engine such as Vili's has all four already and keeps them.

A simple server that does hold state and make versions, for an app that has nothing of its own, is welcome as a part of its own. Nothing else in the library may need it.

What Vili would take: the tree's types; the JSON writer and reader; applying a difference; the pass that compares a list of rows by `id`; the reader's client; the bindings. What it keeps: versions, waits and who may see what; its own walk that makes a world's difference at every tick, until the library's is measured against it; and what it sends to another device under a signature, which must come out byte for byte.

## 2. Where it runs

It runs in four places: an engine's thread in a browser and in Node; a sealed page whose policy allows no code made at run time; a bare JavaScript engine (QuickJS) with no `TextEncoder` and no timer; and another person's device.

So the library uses nothing from Node's built-ins, nothing of the DOM, and never makes code at run time (`eval`, `new Function`). It has no dependency of its own and no validation library. What checks an incoming difference is plain code.

## 3. Parts that import apart

A page takes "apply a difference" and nothing more, and a check on Vili's side keeps a page from importing more than it needs. Each part of the library is an entry of its own that imports only what it uses. Applying a difference imports nothing else of the library.

## 4. Plain JSON values

Everything that reads a tree or applies a difference works on plain JSON values as `JSON.parse` gives them: a group is a plain object, a list is an array. A game's world is read and compared at every tick, and wrapping each node would be paid at every tick.

Spec 3.2 allows this: a reader need not keep the place of a key that reads as a whole number, which is the one thing a plain object does not keep.

## 5. Applying a difference

- **A form that shares.** The value it is given is left as it was, and only the objects and arrays on a change's path are copied, so what did not change is shared with the value before. A whole copy of a view at every tick was measured at about 2.6 ms on a guest's device.
- **Limits a caller sets.** A caller that applies a difference from another device can cap the steps in a path, the length of a string step and the number of changes. Vili's caps today are 64, 1,000 and 10,000.
- **Steps are never escaped** (spec 3.6). Applied to a tree held as JSON, the step `$ref` names the member written `$$ref`.

## 6. An action and a named part where a tree is built

Where a server builds a tree, an action and a named part are objects of their own kind, which no data can pass for. A server can attach something of its own to an action, which is never written out: Vili attaches what runs the action.

So the library has two forms of a tree and the way from one to the other: the form a server builds, with those objects, and the JSON form of section 4, on which reading and differences work.

## 7. Checking arguments is the server's

Spec 6.2 has a server refuse arguments that do not fit an action's `input`. Vili checks arguments with its own schemas. The library's own check of the list in spec 3.4 is plain code that a server may use or leave out, and no part of the library runs it unasked. Most validators of JSON Schema make code at run time, so none may be needed.

## 8. The `$` escape where a tree is written at a high rate

A writer that must look at every key of an app's data for a leading `$` walks that data in JavaScript, where the engine's own `JSON.stringify` wrote it natively before: 8 to 10 microseconds for a late tick of a large game's view, measured. The walk is not measured.

The library gives a writer a way to hand over a value that is known to hold no key starting with `$`, which is then written as it is with no walk. The cost of the walk without it is to be measured on a large value before anyone relies on it.

## 9. The package

- Its name does not begin with `@viliai/`.
- It is taken by a link to the folder beside Vili's, with no publishing.
- Its source is TypeScript that Node runs by stripping types: no enums, namespaces or parameter properties, `.ts` extensions in imports, `import type` for types.

## 10. What "delivered" means

- The library is committed, and there is a version to pin.
- **A conformance suite** drives any server through the three functions of section 1 and says where it departs from the spec. Vili's engine is run against it.

## 11. Which parts are for a hot path

Vili runs on what it takes, so those parts are written to be fast and stable, not only readable: applying a difference in both its forms, reading and writing JSON, and comparing by position. The simple server of section 1 and the example app are written to be read.
