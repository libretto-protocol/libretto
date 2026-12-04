# Findings from building the reference library

4 December 2026. Written while building version 0 of the library from the text of [spec.md](spec.md) alone, by a builder who had not seen the conversation in which the spec was written.

A finding is a place where the text did not say what to build, could be read two ways, said two things, or forced an awkward implementation. Each one says what the text says, what the library needed, and what the library does meanwhile. Nothing here was settled silently, and neither `spec.md` nor `open-questions.md` was changed.

The findings are in three groups by weight:

- **Group 1:** two careful implementers would differ in what they send or in what a reader does with it.
- **Group 2:** the text can be read two ways, and one reading is safe.
- **Group 3:** small.

None of them blocked the build. Section 0 comes first: how a tree is held, what changed while the library was being built, and where it departs from the code it started from.

The spec was amended during the build, in 3.2 and 4.3 (a key that reads as a whole number has no place to keep) and in 3.6 (a step is never escaped). The findings below are against the text as amended. The first version of this file had the first of those as its heaviest finding, and the amendment settles it.

## 0. Three things that are not about the spec's text

### 0.1 How a tree is held in memory, and what it costs

**What the library does.** A tree is held in the written form of section 4, as the values `JSON.parse` gives: a group is a plain object, a list is an array, and an action or a named part is an object with the member `$`. A key that starts with `$` is held as it is written, with one more `$`. Reading, paths, applying a difference and making one all work on this form, so a tree is never wrapped, converted or copied on the way in or out, and the engine's own `JSON.parse` and `JSON.stringify` are the reader and the writer.

Where a server builds a tree, an action and a named part are objects of their own kind (`Action`, `Named`), a group is a plain object with the app's own keys, and `toJson` makes the written form.

**What it costs.**

1. A plain object puts a key that reads as a whole number first, in rising order. Spec 3.2 as amended gives that place no meaning, so this conforms. Nothing in the library keeps such a key's place, and a difference never needs to move one, since both trees it compares have such keys where JavaScript put them.
2. The marks and the escape are in the tree that a reader holds. Code that reads `tree['$ref']` finds nothing where the key `$ref` is held as `$$ref`. `get`, `keysOf`, `kindOf` and `at` read a tree by the app's own keys.
3. A writer that builds a tree looks at every key for a leading `$`. Measured with `measure/escape.ts` on a value of 203,132 characters (2,000 small groups and 500 lines), Node 26.12 on x86-64, the middle of 200 runs after 50 to warm up: the engine alone 0.17 ms, the value handed over with `raw()` 0.18 ms, and every key looked at 0.48 ms. So the look costs about 0.3 ms on that value, and `raw()` removes it. A writer that made the text itself in one pass of plain code took 2.0 ms and was dropped.
4. A named part with a key that reads as a whole number is written with that key in front of its `$`, since a plain object puts it there. Spec 4.1 says a writer MUST write `$` first. This is finding 1.11.

### 0.2 What changed during the build

The task first asked for a group held so that every key's order survives. A first build did that: a group was a plain object, or a `Map` where a plain object would lose a key's place, with a reader and a writer of its own for that case. Then `library-requirements.md` arrived and the spec was amended, and the session that gave the task said that the file binds the milestone and wins where it disagrees. The `Map`, the library's own JSON reader and its own writer were taken out. Nothing of them is left.

From the same file: a second form of applying that writes into the tree it is given (`applyInPlace`); a caller's limits; `raw()`; the argument check as plain code that only the simple server runs, and that it can be told to leave out; and a conformance suite (`conform`).

### 0.3 Where the library departs from the code it started from

The library started from three pieces of Vili's engine: the encoder of a seat's tree, the lookup of a path, and the walk that makes and applies a view's difference. Vili's engine is meant to take the library in their place, so each departure is listed here with its reason. None of them was measured.

**The encoder.**

- *Kept:* the mark `$` written first, the escape of a key that starts with `$`, an action's `input` carried as it is, a group as a plain object in the order it was built, and an action and a named part as objects of their own kind with something of the server's attached.
- *An action's `title` is written whenever it is given.* The engine's encoder leaves it out where it equals the `description`. Spec 3.4 has no such rule, and a reader cannot tell a title left out from one that was never there. An engine that wants the old text gives no title in that case.
- *An action does not hold its own path.* The path is where the action sits, and the spec has no such field. What the engine holds as how to press an action is the action's attachment here.
- *A named part takes any name,* and `link` is added, by spec 3.5 and section 7. The fields `output`, `effect` and fields this version does not know are added by spec 3.4.

**The lookup of a path.**

- *Kept:* a string step is a key, or in a list the `id` of a row, and nothing inherited is ever found.
- *A number step is a position,* by spec 3.6. The engine's lookup takes strings only.
- *Two items with one `id` are named by neither.* The engine's lookup takes the first. Such a list is not a list of rows (spec 3.3), and taking the first would apply a change to the wrong item where a reader's tree had gone astray.
- *A path may end in a field of an action,* by spec 3.6 and 5.2.
- *There are two lookups:* `at` on the written form, where a step finds the member written with its escape, and `actionAt` on the built form, which is the engine's lookup with the rules above.

**Making a difference.**

- *Kept:* one walk over both trees with one path grown and shrunk as it goes and copied only into a change; a list of the same length compared item by item; values compared as they are and never as text; and comparing by position alone, with `rows: false`, which is the engine's walk in the new format.
- *Every change says its kind,* and items are added to a list by `insert`, where the engine's format uses `append` for that and says a removal by leaving the value out. This is spec 5.2, decision A2.
- *A group whose keys moved is no longer set whole.* A key that came in the middle is a `set` with `before`, and one that changed its place is a `move`. The engine's walk sets the whole object unless the new keys come last.
- *A list that grew or shrank in one place* gets an `insert` or its removals, by what the two lists share at their start and their end. The engine's walk does this only for a list that grew at its end, and sets any other whole.
- *A list of rows is compared by `id`,* unless `rows: false`. This costs a pass over each such list to find its rows.
- *A text that grew at its end is an `append`.*
- *One `set` of a node stands in for the changes under it where that is judged smaller* (2.10). This costs a weighing of the node, cut off as soon as it passes the size of the changes.

**Applying a difference.**

- *Kept:* the form that shares, with its set of the objects and arrays made in the run; the tree given is never written to; a path that names nothing is refused.
- *A misfit is an answer, not an exception.* `apply` answers a sentence, and the engine's throws. A reader is expected to meet a misfit and read whole (spec 5.3).
- *The form that copies the whole tree first is `applyInPlace` of a copy.* `applyInPlace` writes into the tree it is given and copies nothing of it, which is the engine's copying form without the copy. It never writes to what a change brought, which the engine's form does.
- *A step is turned into the name it is written under,* so the step `$ref` finds the member `$$ref`. This is one look at a step's first character.
- *More is refused:* the cases of 1.3, and a caller's limits.

## 1. Two implementers would differ

### 1.1 A difference and a key that reads as a whole number

**The text.** Section 3.2 as amended: "A reader need not keep the place of such a key, and an app MUST NOT give its place a meaning." Section 5.2: a `set` adds a key "in front of `before` or at the end", and a `move` moves a key.

**What was needed.** What a `set` with `before`, or a `move`, means for such a key, and for a neighbour that is one. A writer that keeps every key's order can send `{"path": ["2024"], "move": true, "before": "a"}`. A reader that holds a plain object cannot do it. Section 9 asks that a difference applied to one tree "gives" the other, and for these two readers the trees differ in the order of their members.

**Meanwhile.** `apply` does what the change says as far as a plain object allows: the key is set or stays, and it lies where JavaScript puts it. The library's own differ never moves such a key. Two trees are "the same" for the library when their members are in the same order as JavaScript gives them. The spec could say that a change never moves such a key and that `before` on one is not binding.

### 1.2 A `set` cannot be read into a typed tree without the tree

**The text.** Section 5.2: "A node in a `set` or an `insert` is written as section 4 says. A `set` at a field of an action carries that field's value as it is, so an `input` is a JSON Schema with nothing escaped."

**What was needed.** To read `{"path": ["add", "input"], "set": {"$defs": {…}}}` a reader must know whether `add` is an action. If it is, the value is a schema and `$defs` stays. If `add` is a group, the value is a node and the member is the key `defs` written with its escape. The change does not say which, and an earlier change of the same difference may have made `add` what it is. So a reader that turns JSON into typed nodes cannot decode a difference by itself: it has to decode each change while applying it.

**Meanwhile.** The library applies a difference to the tree in its written form, where a `set` places the JSON value as it stands and the question does not come up. A reader in a language that reads into typed nodes will meet it. A member that says which it is, or a rule that a field is never set through a path that could be a key's, would remove it.

### 1.3 What "does not fit" covers

**The text.** Section 5.3: a change does not fit where "its path names nothing, or what it names is of the wrong kind".

**What was needed.** What a reader does with a change that is wrong in some other way. Each of these came up:

- a `before` that names a neighbour that is not there, or names the node being moved;
- a `set` that replaces something and carries `before`, which 5.2 forbids a writer;
- a change with none of the five kinds, with two of them, or with only a member this version does not know, as a later version's new kind would look;
- `"remove": false` or `"move": false`;
- a path with a step that is neither a string nor a whole number that is not negative;
- an `append` whose text holds half of a surrogate pair;
- a `set` at the empty path whose node is not a group;
- a position in `before` equal to the list's length, which names no neighbour.

**Meanwhile.** All of them do not fit: the reader drops the difference and reads whole. That is always safe, and it makes a later version's new kind of change cost one whole read on an old reader, which seems the intended way to grow.

### 1.4 What `settled` does together with `wait`, and without it

**The text.** Section 6.1: "With `wait`, a server that would answer 'nothing changed' MAY hold the request for up to that many seconds and answer as soon as something changes." "With `settled`, the server also holds the request while more is coming (6.4), and answers when nothing is, or when `wait` is up." Section 6.4: "A read that is answered with no changes and no `busy` says the work ended and changed nothing."

**What was needed.** Two cases.

- A seat acted, the work ended and changed nothing, and the seat reads with `since`, `settled` and `wait: 60`. By "also", the server may hold this read for sixty seconds, since nothing changed. By 6.4 the seat wants the answer now.
- A read has `settled` and no `wait`. "Or when `wait` is up" gives it no end.

**Meanwhile.** With `settled` the simple server holds a read only while the scene is busy, and answers at once when it is not, whether or not anything changed. A read with `settled` and no `wait` is held for the server's own longest hold, thirty seconds unless set. The second case is within "a server MAY answer sooner than asked". The first is a choice the text allows and does not require, and a seat cannot rely on it across servers.

### 1.5 The `version` of an act whose scene is gone, and an act at an address that has moved

**The text.** Section 6.2: the answer is `{"taken": true, "version": "v19"}`, and "`version` is the scene's version once the action was recorded." `moved` is "the address the action took the seat to".

**What was needed.**

- An action that removes the scene it is in ("delete this order"), or after which the seat may no longer read it. There is then no scene to have a version.
- An act at an address whose read answers `moved`. The text has `moved` on a read and on a taken act, and no refusal for this.

**Meanwhile.** Where the scene cannot be read once the action was recorded, the answer has `taken` and no `version`, and where the scene's read then answers `moved`, the act's answer carries that address. An act at an address that has moved is refused with the code `gone` and a sentence that names where the scene is. The types make `version` optional for this reason.

### 1.6 The form of `issues`

**The text.** Section 6.3: "`issues`: Optional. By argument: a sentence for each argument that did not fit."

**What was needed.** The JSON. An object from an argument's name to one sentence, or a list of pairs. What stands for an argument inside a nested object. Where a problem goes that is about no single argument: the arguments are not an object, or an argument is given that the action does not take.

**Meanwhile.** `issues` is an object from the name of a top-level argument to one sentence. A problem inside a nested value is said in the sentence of the top-level argument that holds it. An argument that the action does not take gets an issue under its own name. A problem with the arguments as a whole is said in `sentence` alone. The refusal's `sentence` repeats every issue, so a reader that goes by the sentence loses nothing.

### 1.7 Whether `value` and the arguments are written as section 4 says

**The text.** Section 6.2: "`value`: What the action returned: data." "`input`: The action's arguments, an object that fits its `input` schema." Section 4.2 gives the escape for a tree, and 5.2 says of a node in a `set` that it is written as section 4 says. Nothing says it of `value`.

**What was needed.** Whether the key `$ref` in a returned value is written `$$ref`. Data is a node by 3.1, which points to yes. The `output` schema it "fits" is a JSON Schema of the plain value, which points to no, or to a validator that has to take the escape off first. The same question for the arguments of an act and for the `input` a check's answer carries.

**Meanwhile.** `value` is written as section 4 says, with the escape, because it is data. The arguments of an act and a check, and every schema, are plain JSON with nothing escaped. So an `output` schema describes the value before it is written.

### 1.8 What "keeps that `id`" asks

**The text.** Section 5.2, on `set`: "what a row's `id` named keeps that `id`."

**What was needed.** Whether this binds the node given (it has to carry the same `id`) or the reader (it keeps the old `id` whatever the node says). And whether a `set` by position may put a row with another `id` in a row's place, which a writer that compares by position will do.

**Meanwhile.** A `set` that names a row by its `id` does not fit unless the node is a group or a named part with that `id`. A `set` by position puts whatever it is given, so a list of rows can change a row's `id` that way, against 3.3's "a row's `id` does not change while the row is in the list". The library's own differ never does it for a list it compared by `id`.

### 1.9 Where a field goes when a change adds it to an action

**The text.** Section 4.1: an action's fields are written "in the order `title`, `description`, `input`, `output`, `effect`, `off`". Section 3.4: a reader keeps a field it does not know. Section 5.2: a change may set a field.

**What was needed.** A reader that holds a tree as JSON holds an action's fields in some order. After `{"path": ["pay", "title"], "set": "Pay"}` the reader has to put `title` somewhere, and after it the reader's tree and the server's should be the same text. Nothing says where a field this version does not know is written, or where a second unknown one goes.

**Meanwhile.** `apply` puts a field that a change adds at its place in the order of 4.1, and an unknown field after the six, after the unknown ones already there. The differ sets an action whole where the unknown fields of the two trees are in any other order. A reader that does not know this rule still reads the same action, in a different order of members.

### 1.10 How a server that keeps nothing names a version

**The text.** Section 5.1: a version "names one state of one scene as one seat sees it". Section 6.1: "A server need keep nothing for a reader between requests", and "a server that has lost everything answers the next read whole."

**What was needed.** A server that counts its versions must remember the count. One that lost it and starts again can give an old version's name to a new state, and a reader that holds the old one is then told "nothing changed" when something did. So "keep nothing" forces a version that is made from the state: from the tree's content, or from a revision the app keeps durably. The text does not say that two states may never share a version across a restart, and it does not say whether one state that comes back (a count that goes 1, 2, 1) may have the version it had.

**Meanwhile.** The simple server's version is a hash of the tree's written text, so the same tree always has the same version, on any server, with nothing remembered. A state that comes back has its old version, and a reader that held it is told "nothing changed", which is true of the tree. The costs: the whole tree is written and hashed at every read; the hash is 64 bits and not cryptographic, so someone who writes into a scene could look for two states that collide; and an app with a cheap revision of its own cannot hand it in yet.

### 1.11 The mark first, in a named part with a key that reads as a whole number

**The text.** Section 4.1: "A writer MUST write `$` first. A reader SHOULD accept it anywhere in the object." Section 4.3 as amended lets a reader, and so a writer that holds plain maps, lose the place of a key that reads as a whole number.

**What was needed.** A named part may hold a key of data that reads as a whole number (2.4). A writer that holds it as a plain object writes that key before `$`, and cannot do otherwise without writing the text itself, which was measured at four times the cost (0.1). So the MUST of 4.1 and the leave of 4.3 meet in this one case, and a reader that takes the SHOULD as optional and looks for `$` only in the first place reads such a part as a plain group.

**Meanwhile.** The library writes such a part with the whole-number keys first, and reads `$` wherever it is. The differ sets such a part whole where its keys changed. A rule that a named part holds no key that reads as a whole number, or a MUST on the reader in 4.1, would close it.

## 2. Two readings, one of them safe

### 2.1 Whether the top of a tree may be a named part

**The text.** Section 3.1: "The top of a tree is a group", in a table where a group and a named part are separate kinds. Section 3.5: "A named part is a group with a name." Section 5.2: at the empty path, `N` "MUST be a group".

**Meanwhile.** The top is a group with no name. The check reports a named part at the top, and a `set` of one at the empty path does not fit. A scene that is only a talk puts the talk under a key.

### 2.2 What a number is

**The text.** Section 3.1: "a finite value that an IEEE 754 double holds exactly."

**What was needed.** `0.1` is not a value a double holds exactly, and it is the commonest fraction in JSON. The sentence probably means that a number is a finite double and that a whole number beyond 2^53 is not safe.

**Meanwhile.** Any finite double is a number. A text such as `12345678901234567890` or `0.1` is read to the nearest double by the engine, without notice. Negative zero is written `0`.

### 2.3 The order and the names of an action's arguments

**The text.** Section 3.4: each argument is "a property of `input`". Section 4.2: nothing inside an `input` is read as a node.

**What was needed.** A face draws a form's fields in some order, and the only order there is to follow is that of `properties`, which JSON Schema itself gives no meaning. Nothing says that this order is the arguments' order, that an argument's name should be a name in the sense of 3.2, or what happens to one that reads as a whole number.

**Meanwhile.** A schema is carried as the engine read it, so its properties are in the order written, except for a name that reads as a whole number.

### 2.4 "Only data can hold a key that starts with `$`"

**The text.** Section 4.2 says this and points to 3.2. Section 3.2 requires a name only of a key "that leads to an action or a named part". So a group that holds an action may also hold a key of data that starts with `$`, and that group is not data. A named part may hold one too.

**Meanwhile.** The writer escapes such a key wherever it is, and the reader takes the escape off wherever it is. Nothing breaks. The sentence in 4.2 is wrong as it stands, or 3.2 means more than it says.

### 2.5 An action's `input`, its formats, and arguments it does not take

**The text.** Section 3.4: `input` is "a JSON Schema (draft 2020-12) whose top level is an object schema", "absent when the action takes no arguments". It lists "text of a known form" with `"format"`.

**What was needed.**

- Whether `"type": "object"` must be written. A schema with only `properties` is an object schema to a reader of JSON Schema and lets a string through.
- Whether a format is checked. In draft 2020-12 `format` asserts nothing unless a validator is told to.
- What a server answers to arguments given to an action that has no `input`.

**Meanwhile.** The check reports an `input` whose `type` is not `"object"`. The library's argument check asserts the four formats named. An action with no `input` takes no arguments, and any argument given to it is refused as `invalid`. Arguments left out are read as an empty object.

### 2.6 An act whose path is not an action's name

**The text.** Section 3.6: an action's name "holds strings only". Section 6.2: `path` is "the action's name".

**What was needed.** What a server answers to `["items", 1, "remove"]`, which finds the action and is not its name.

**Meanwhile.** It is refused with `gone`, like a path that names nothing or names something that is no action. Naming an action by its row's position is what the `id` is there to prevent.

### 2.7 `append`, `insert` and `move` at a field of an action

**The text.** Section 5.2: "A change MAY name a field of an action", with `set` and `remove` as the examples, and `append` "names a string".

**Meanwhile.** An `append` to a field that holds a string fits. An `insert` and a `move` at a field do not, and neither does `before` on a `set` of a field. The differ only ever sets or removes a field.

### 2.8 What a reader does with a tree that is not well written

**The text.** Section 4 says what a writer writes. It does not say what a reader does with a member written twice, with a `$` whose value is not a string, with a name that has one `$` in front (which no writer writes) beside the same key without it, or with a field such as `"off": 5`.

**Meanwhile.** The engine keeps a member written twice at its first place with its last value. The check reports a `$` that is not a string, a key that occurs twice once the escape is off, and a known field of the wrong kind. `apply` checks none of this, so a reader that does not run the check can hold such a tree. Turning the written form into built objects (`fromJson`) refuses all three, with a sentence that names the path.

### 2.9 The name of a named part

**The text.** Section 3.5: a name defined elsewhere "MUST contain a `.`".

**What was needed.** Nothing else is said of a name's form, so `"."` and `"a b.c"` pass. `action` cannot be a name, since `{"$": "action"}` is an action, and the text does not say so.

**Meanwhile.** The check accepts the five names and any name with a `.` in it. The builder refuses the name `action`.

### 2.10 "Where the tree is the smaller"

**The text.** Section 5.3: a server "SHOULD" send a whole tree "where the tree is the smaller".

**What was needed.** Smaller in what. Bytes of UTF-8 cost a pass over every string.

**Meanwhile.** The differ judges size in characters of JSON, a string taken as its length with its quotes and no escapes counted. It is an estimate made without writing anything. At every node it keeps the changes found beneath or one `set` of the node, whichever it judges smaller.

### 2.11 An act's `changes` where the whole tree would be smaller

**The text.** A read may answer the whole tree. An act's answer has `since` and `changes` and no `tree`.

**Meanwhile.** The act's answer then carries one `set` at the empty path, which is a difference by 5.2.

### 2.12 Small things about the requests

- **`busy`.** The text shows `"busy": true`. The library never writes `"busy": false`, and reads anything but `true` as not busy.
- **`wait`.** Seconds, and nothing says whole seconds. The simple server takes a fraction, treats a number that is not above zero as no wait, and caps every hold.
- **`at` on a check.** A check has no `at`, so it cannot be told that it would be refused as `stale`.
- **A refused read.** It is told from the other answers only by having `sentence` and none of `tree`, `changes` and `moved`. The reader tests for those three first.
- **An address.** Two addresses are the same scene to the simple server only when they are the same string, so `/orders?a=1&b=2` and `/orders?b=2&a=1` are remembered apart.

### 2.13 A string step at a list that is not wholly a list of rows

**The text.** Section 3.6: "A string step may be used only at a list of rows."

**What was needed.** Whether a reader checks the whole list at every step. That costs a pass with a set of every `id`.

**Meanwhile.** A string step finds the one item with that `id`. Where two items have it, the step names nothing. The other items are not looked at, so a list with one item that has no `id` still answers for the rest.

## 3. Small

- **A string with half a surrogate pair** can be written in JSON text as an escape. The reader takes it, the check reports it, and an `append` of one does not fit.
- **An empty `off`.** An action with `"off": ""` is off. The check does not report the empty sentence.
- **An unknown value of `effect`.** The check reports anything but `read` and `destroy`. A reader keeps it.
- **A field of an action whose name starts with `$`.** The library treats a field's name as it treats a key: written with one more `$`, read with one taken off.
- **What section 7 asks of each named part** (a talk's `lines`, a link's `to`) is not checked. The task asked for a check of section 3.
- **What `value` fits.** The simple server does not check a returned value against the action's `output`.

## 4. What is built, and what is not

Built: the written form; the built form and the way both ways; the check of section 3; paths and the list of a tree's actions; applying a difference and making one; the argument check for the list of 3.4; a simple server with versions, a cache and waits; a reader; and a shop as an example, driven from a script.

Also built: a second form of applying that writes in place, and a conformance suite that drives any server through its three functions.

Not built, on purpose: the bindings; a face; a read of one part and an answer of nothing (6.6 as it then was); a way to call off a read that is being held; and checks on the shape of a request that arrives as JSON.

Measured: the cost of looking at every key for a leading `$` (0.1), and nothing else. Every other claim about speed is an expectation. No test had been run when this was written. The tests were run afterwards: 25 in ten files passed on 4 December 2026.
