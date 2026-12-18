# Libretto: a scene as state and actions

Working draft, version 0. 17 December 2026.

Nothing here is stable. The choices behind this draft are listed in [decisions.md](decisions.md).

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as RFC 2119 defines them.

## 1. What this is

An app shows each of its screens as one tree: what is so, and what can be done. Libretto defines that tree, how it is written as JSON, how a change to it is sent, and the requests by which it is read and acted on.

Everyone who uses the app reads the same tree. A person reads it through a face that draws it. A model reads it and answers with an action. A program reads it and calls an action. None of them is given more than the others, and what one can do the others can do.

This document defines:

- a data model (section 3) and its one required encoding, JSON (section 4);
- versions and differences (section 5);
- the requests: read, act and check (section 6);
- the parts that mean the same in every app: a conversation, an approval, a field, an image, a link, a sidebar and data (section 7).

It does not define how an app is written, how a face draws a tree, how a seat proves who it is, or how a request travels. A binding defines how a request is written, and so which transports can carry it (section 8).

Nor does it say who may fill a seat, who pays for a model that fills one, or which actions a seat is given. A server decides what each seat's tree holds, and the protocol carries it.

## 2. Terms

- **Server:** the party that holds an app's state and answers requests.
- **Seat:** a party that reads the app and acts in it. A seat is filled by a person through a face, by a model, or by a program. Every request is made as one seat, and the server answers what that seat may see and do.
- **Address:** a string that names a scene. It starts with `/` and may end in a query: `/orders/42`, `/orders?status=open`.
- **Scene:** what the server shows one seat at one address.
- **Tree:** a scene's state and actions at one moment (section 3).
- **Version:** an opaque string that names one state of a scene as one seat sees it (section 5).
- **Message:** one entry of a conversation: words said in it, by whom, and whether they are still being written, were finished, failed or were cut (7.1). A binding of messages (section 8) means by the word what it carries, a request or an answer, and never an entry of a conversation.

## 3. The data model

### 3.1 Nodes

A tree is made of nodes. A node is one of:

| Node | What it is |
| --- | --- |
| a value | Null, a boolean, a number or a string (3.2). |
| a group | Members, each under its key, in order (3.3). |
| a list | Items, in order (3.4). |
| an action | Something the seat can do (3.5). |
| a named part | A node that means the same in every app (3.6). |

**Every node has one form, whatever it says.** A group with a title is written as a group without one is, but for its title, and so is every other node: a node's words never change its form, and never change a path (3.7, 3.8).

The top of a tree is a group. A scene that is only a conversation holds the conversation among its members.

**State** is every node that is not an action. **Data** is JSON that is not read into nodes: an action's fields, the members that section 7 defines for a named part where it says they hold data, and what a `data` part holds (7.7).

### 3.2 Values

A value holds null, a boolean, a number or a string.

- A number is one kind: a finite IEEE 754 double. A whole number and a fraction are not different kinds, and a whole number beyond 2^53 is not safe to send.
- A string is a sequence of Unicode scalar values. It never holds half of a surrogate pair.

A value has an optional `title`, its words as a face shows them in place of its key; an optional `description`, what it is, as one sentence in the app's words; and an optional `format`, how to read it: `date`, `date-time`, `email`, `uri`, or a name the app and its faces agree on, such as `money`.

### 3.3 Groups and keys

A group's members map keys to nodes. A key is a string, and no key occurs twice in a group. A group has an optional `title` and `description`, as a value has, and an `id` where it is a row (3.4).

**A group's order is part of what it says.** It is the order the app gave: a face draws the members in it, and a reader reads them in it. Whatever carries a tree MUST keep every group's order, with the one exception below.

No key starts with `$`: a step that does names a field the protocol defines (3.8). A key that leads to an action or a named part, directly or through groups and lists below it, MUST be a **name**: one letter, then any number of letters, digits, `_` and `-`. Letters and digits are those of any script (the Unicode categories L and N). So such a key never reads as a number.

Any other key may be any string that does not start with `$`. One kind of key is outside the rule on order: a key that reads as a whole number (`"2024"`: digits only, with no zero in front). Some languages put such keys first in a map, in the order of their numbers, whatever order they came in. A reader need not keep the place of such a key, and an app MUST NOT give its place a meaning.

### 3.4 Lists and rows

A list holds items, each a node, in order. A list has an optional `title` and `description`, as a value has.

A **list of rows** is a list in which every item is a group or a named part with an `id`: a non-empty string that does not start with `$` and that no other item of the list has. A group's `id` is its own, beside its members, and never one of them; a named part's is the member `id` that section 7 gives it. Each item is a **row**, and a row's `id` does not change while the row is in the list.

A list MUST be a list of rows where any of its items holds an action at any depth, since a row's `id` is part of the action's name (3.8). A server MAY treat any other list as a list of rows, by naming its items by `id` in a difference (5.2), and the same then holds for that list.

In every other list an item's `id` names nothing. It may repeat, and it may change.

A string step finds the one item of a list that has that `id` (3.8). Where two items have it, the step names nothing.

### 3.5 Actions

An action is a node of its own kind. It has six fields, all optional:

| Field | What it holds |
| --- | --- |
| `title` | Its words as a face shows them, for example on a button. Where it is absent, a face uses the action's key. |
| `description` | What the action does, as one sentence in the app's words. An app SHOULD give one. |
| `input` | The action's arguments: a JSON Schema (draft 2020-12) whose top level is an object schema. Absent when the action takes no arguments. |
| `output` | What the action returns when it is taken (6.2): a JSON Schema. Absent when it returns nothing, or does not say. |
| `effect` | `"read"`: the action changes nothing. `"destroy"`: what it does cannot be undone. Absent: it changes something. |
| `off` | Why the action cannot be done now, as a sentence in the app's words. |

**An action with `off` is still there.** It tells the seat what could be done and why not now. A seat may call it all the same, and the server refuses it with that sentence (6.3).

`effect` is for a host that asks a person before it lets a model act: it need not ask for a `read`, and it should for a `destroy`. A server MUST NOT say `read` of an action that changes anything a seat can see.

An action that does not apply at all is absent from the tree. An action that applies but not now has `off`. An app SHOULD prefer `off` to absence where the seat would otherwise wonder why the action is missing.

A reader MUST NOT act on a field of an action that it does not know. That holds for a value of `effect` it does not know too. A reader that keeps a tree to apply differences to keeps the field, so a later change that names it still fits.

`off` is a sentence, never an empty string. `input` says `"type": "object"` in so many words. The order of its `properties` is the order of the arguments, and an argument's name SHOULD be a name (3.3). An action with no `input` takes no arguments, and a server refuses any that are given.

**Arguments a face can draw.** Any JSON Schema may describe an argument. A face is expected to draw at least these, each a property of `input`, with `title` and `description` as the argument's words and `default` as the value it starts with:

| An argument | Its schema |
| --- | --- |
| text | `{"type": "string"}`, with `minLength` and `maxLength` |
| text of a known form | the same with `"format"`: `date`, `date-time`, `email` or `uri` |
| a number | `{"type": "number"}` or `"integer"`, with `minimum` and `maximum` |
| yes or no | `{"type": "boolean"}` |
| one of several | `{"type": "string", "enum": […]}`, or with words for each choice, `"oneOf": [{"const": …, "title": …}, …]` |
| several of several | `{"type": "array", "items": …}` with optional `minItems` and `maxItems`, and `uniqueItems: true` for distinct picks, the items a string with `enum`, or with `anyOf` or `oneOf` of `const` and `title` |

A face that cannot draw an argument's schema lets the person give the value as JSON, or says that it cannot.

A server that checks arguments checks these four formats, though JSON Schema by itself only notes a format.

The list is the one the Model Context Protocol allows in the forms a server asks a person to fill, as its draft stood on 4 December 2026, so a host that draws one draws the other. An argument outside the list (a nested object, a list of anything but choices) is allowed here and is not in those forms.

### 3.6 Named parts

A named part is a node with a name. **The name says what the part is and adds no way of reading or acting.** Whatever a named part offers is state and actions inside it, so a reader that ignores the name loses nothing it could do.

Section 7 defines seven names: `conversation`, `approval`, `field`, `image`, `link`, `sidebar` and `data`. A name defined anywhere else MUST contain a `.` (`example.gauge`). `action`, `value`, `group` and `list` are never a part's name.

A part's members are those that section 7 defines for it, each written as section 7 says, and MAY be the app's own besides. Each of the app's own members is a node, under a key that follows 3.3, as an approval's answers are.

A reader MUST treat a named part whose name it does not know as a group whose members are the part's members that are nodes.

### 3.7 A node's words

A key is a node's name: a step of the path of every action under it (3.8). Where nothing else is said, it is also the words a person reads for it. But a name is not words. It takes no punctuation, it cannot be translated, and rewording it renames every action under it. So a node that needs words says them in itself, and words never change a path.

**Every node says its own words, in itself.** A value, a group and a list have a `title` and a `description`, and a value a `format` (3.2 to 3.4). An action has its `title` and `description` (3.5), and each argument its own in the action's `input`. Every named part has its words among its members (section 7). Words are in the tree and travel in every read, so they may change from one read to the next. A node with no words of its own is drawn by its key.

### 3.8 Paths

A path names a node, or a field of one, by the steps from the top of the tree down to it. A step is a string or a whole number that is not negative.

- At a group, a string step is one of its members' keys.
- At a list, a number step is a position, the first item being 0. At a list of rows, a string step is the `id` of a row.
- At a named part, a string step is one of the app's own members' keys.
- **A string step that starts with `$` names a field the protocol defines**, and the rest of the step is the field's name: at a value `$value`, `$title`, `$description` and `$format`; at a group `$id`, `$title` and `$description`; at a list `$title` and `$description`; at an action one of its fields (3.5); at a named part one of the members section 7 defines for it.
- A step at a field that holds data is the path's last step, but in a part's members that section 7 defines as a list of records with an `id`, a conversation's `messages`, where a string step is a record's `id` and a `$` step one of its members.
- A step at a member that section 7 says holds nodes, a sidebar's `$value` or a conversation's `$approvals`, goes on as at that node or list of nodes.

The empty path names the top. A path names nodes, not JSON members: a group's `members` and a list's `items` are never steps, and nothing in a step is escaped.

```json
["order", "pay"]
["items", "b7", "remove"]
["order", "total", "$value"]
["desk", "$say"]
["desk", "$messages", "m9", "$text"]
```

A number step may be used at any list, a list of rows included. A string step may be used at a list only where it is a list of rows.

**An action's name is its path.** It holds strings only, since every list on the way to an action is a list of rows. A path that reaches an action through a position is not its name, and an act that gives one is refused (6.3). A path is always carried as a sequence of steps and never joined into one string: a row's `id` is the app's own and may hold any character.

## 4. The JSON encoding

A tree is written as JSON text (RFC 8259) in UTF-8.

A text does not conform where a member is written twice in one object, where a node is not an object with a member `$` that is a string, where a key starts with `$`, or where a field that this document defines is of the wrong kind. A reader MAY refuse such a tree, and then treats the read as failed.

### 4.1 Nodes

Every node is written as a JSON object whose member `$` says what it is, followed by its fields in the order below. A field that is absent is left out.

| Node | Written as |
| --- | --- |
| a value | `{"$": "value", "title", "description", "format", "value"}`, its `value` null, a boolean, a number or a string. |
| a group | `{"$": "group", "id", "title", "description", "members"}`, its `members` an object from each key to its node, in the group's order. |
| a list | `{"$": "list", "title", "description", "items"}`, its `items` an array of its nodes, in order. |
| an action | `{"$": "action", "title", "description", "input", "output", "effect", "off"}`. |
| a named part | `{"$": "<name>", …}`: the members section 7 defines for it, in the order of its table, then the app's own, each a node, in the app's order. |

`value`, `members` and `items` are always there, so a value of null is written `{"$": "value", "value": null}` and an empty group `{"$": "group", "members": {}}`.

Anywhere else in a tree a JSON value is data, written as it is: an action's fields, a part's members that hold data, and what a `data` part holds (7.7). Nothing in data is read as a node, and nothing in it is escaped. An action's `input` is a JSON Schema with its own `$` keywords.

A writer MUST write `$` first. A reader MUST accept it anywhere in the object: a writer that holds a node as its language's plain map writes a key that reads as a whole number in front of it (3.3).

### 4.2 Keys that start with `$`

No key of a group and no row's `id` starts with `$` (3.3, 3.4), so nothing in a tree is escaped. A writer MUST NOT write such a key, and a reader MAY refuse a tree that has one.

### 4.3 Order

JSON leaves the order of an object's members to whoever reads it. This encoding does not: a writer MUST write a group's `members` in the group's order, and a reader MUST keep the order it read, except for the place of a key that reads as a whole number (3.3).

A reader therefore needs a parser that keeps the order of members. Most do. One that reads into a map without order, or into one that sorts its keys, does not conform. A parser that reads into a map which moves only the keys that read as whole numbers does conform: no name is such a key (3.3), so every key that leads to an action keeps its place.

### 4.4 An example

A shop's order, at `/orders/42`:

```json
{ "$": "group", "members": {
  "order": { "$": "group", "title": "Order 42", "members": {
    "status": { "$": "value", "value": "open" },
    "total": { "$": "value", "title": "Total", "format": "money", "value": "38.00 EUR" }
  } },
  "customer": { "$": "link", "title": "A. Reader", "to": "/customers/7" },
  "items": { "$": "list", "items": [
    { "$": "group", "id": "a1", "members": {
      "name": { "$": "value", "value": "Tea, 250 g" },
      "quantity": { "$": "value", "value": 2 },
      "remove": { "$": "action", "description": "Takes this item out of the order." }
    } },
    { "$": "group", "id": "b7", "members": {
      "name": { "$": "value", "value": "Teapot" },
      "quantity": { "$": "value", "value": 1 },
      "remove": { "$": "action", "description": "Takes this item out of the order." }
    } }
  ] },
  "add": {
    "$": "action",
    "title": "Add an item",
    "description": "Adds an item to the order.",
    "input": {
      "type": "object",
      "properties": {
        "name": { "type": "string", "minLength": 1 },
        "quantity": { "type": "integer", "minimum": 1 }
      },
      "required": ["name"]
    }
  },
  "pay": {
    "$": "action",
    "description": "Pays for the order.",
    "off": "The order is already paid."
  }
} }
```

The action that removes the teapot is named `["items", "b7", "remove"]`. The action `["pay"]` is there and cannot be done now. The order's total is the value at `["order", "total"]`, and the text it holds is at `["order", "total", "$value"]`.

### 4.5 Other encodings

The data model is the standard, and JSON is its one required encoding. Another encoding of the same model is a binding of its own. It MUST carry every tree the model allows and nothing the model does not, and it MUST keep a group's order. An encoding whose own rules give a map's order no meaning (CBOR, by RFC 8949 section 5.6) has to write a group as a sequence of keys and values.

## 5. Versions and differences

### 5.1 Versions

A version is a non-empty string. It names one state of one scene as one seat sees it. It means nothing to a reader, which only keeps it and hands it back. Two versions are compared for being the same, and in no other way.

A server MUST NOT give one version to two different states of a scene as one seat sees it, ever, a restart included. So a server that keeps nothing makes a version from the state itself, or from a revision the app keeps for good, and never from a count it could lose. A state that comes back MAY have the version it had.

So a version need not tell the order of states. Where a scene goes from A to B and back to A, a server that makes versions from the state gives the second A the first one's version. A reader loses nothing by it, since what it holds is the scene as it is. An act whose `at` (6.2) names that version is taken as chosen on the scene as it is now, though the seat chose it before B: a server that has to tell the two apart makes versions that do not recur.

Every answer that gives a tree or a difference says which version it brings the reader to.

### 5.2 Differences

A difference is a list of changes. Applied in order to the tree at one version, it gives the tree at another.

A change is a JSON object with a `path` (3.8) and exactly one of `set`, `remove`, `insert`, `append` and `move`.

| Change | What it does |
| --- | --- |
| `{"path": P, "set": N}` | The node or field at `P` becomes `N`. |
| `{"path": P, "remove": true}` | The node or field at `P` is taken out. |
| `{"path": P, "insert": [N, …]}` | The nodes are put into the list at `P`. |
| `{"path": P, "append": "…"}` | The text is added to the end of the string at `P`. |
| `{"path": P, "move": true}` | The node at `P` moves within its group or list. |

`set`, `insert` and `move` may carry `before`, a step that names a neighbour: a key in a group, a row's `id` or a position in a list. What is added or moved goes in front of that neighbour. Without `before` it goes to the end. A position in `before` counts the list as it is before the change. `before` never names the node that is moved. A key that reads as a whole number has no place (3.3): a writer MUST NOT move one, name one in `before`, or give `before` when it adds one.

A node in a `set` or an `insert` is written as section 4 says. A `set` at a field, a path whose last step starts with `$`, carries the field's value as it is: `["order", "total", "$value"]` takes a string, and an action's `$input` a JSON Schema. No path goes inside data. So what a change carries depends on what its path names in the tree at that moment, and a reader that turns JSON into nodes of its own reads each change as it applies it, not before.

**`set`.** Where `P` is empty, `N` replaces the whole tree and MUST be a group. Where `P` names something that is there, `N` replaces it in place: a key keeps its place in its group and an item its place in its list. Where the path names a row by its `id`, `N` MUST have that `id`. Where it names an item by its position, `N` may be anything: the row that was there is gone and another has come. Where `P`'s last step is a key its group does not have, the key is added, in front of `before` or at the end. A `set` that replaces something MUST NOT carry `before`.

**`remove`.** `P` names a key of a group, a row or a position of a list, or a field that may be absent. The items of a list after the one removed move up.

**`insert`.** `P` names a list, or a part's member that section 7 defines as a list. The nodes go in, in the order given, in front of `before` or at the end. Items are added to a list with this, never with `set`.

**`append`.** `P` names a field that holds a string: a value's `$value`, or a part's member such as a message's `$text`. The text is itself a string by section 3.1, so a writer that cuts a growing text never cuts through a surrogate pair. A string changes any other way by `set`.

**`move`.** `P` names a key of a group, or a row or a position of a list.

A change MAY name a field, so a value that changes, a title that is reworded or an action that goes off is one small change. A field takes `set`, `remove` where it may be absent, and `append` where it holds a string, and nothing else, and no `before`. A field that is added goes to its place in the order of section 4.1, and one this document does not define goes after those, behind any such field already there.

```json
{ "path": ["order", "total", "$value"], "set": "19.00 EUR" }
{ "path": ["pay", "$off"], "set": "The order is already paid." }
{ "path": ["pay", "$off"], "remove": true }
```

### 5.3 Applying a difference

A reader applies the changes in order, each to what the one before it left.

A difference holds only for the version it starts from. Where a change does not fit the tree the reader holds, the reader MUST drop the whole difference and read the scene whole (6.1). A change does not fit where its path names nothing or names something of the wrong kind, and also wherever it is not what section 5.2 describes: it has none of the five kinds or more than one, a kind the reader does not know, a kind whose value is not what that kind takes (`"remove": false`), a step that is neither a string nor a whole number that is not negative, a `before` that names nothing or names the moved node, a `before` on a `set` that replaces, a `set` at the empty path that is not a group, or an `append` that is not a well-formed string. So a kind of change that a later version adds costs an older reader one whole read.

A server MAY send a whole tree wherever it could send a difference, and SHOULD where the tree is the smaller, by its own estimate.

A writer is free in how it says a change. It MAY name an item of any list by its position, and it is never required to find a move, an insertion or a growing text: a `set` of the list or of the string says the same at a greater size. A server that changes much at a high rate, as a game's world does at every tick, can compare by position alone.

### 5.4 An example

A conversation in which one message is being written, and then two things happen: someone else says a message, and the message being written is finished.

```json
[
  {
    "path": ["debate", "$messages"],
    "insert": [{ "id": "m3", "speaker": "Host", "text": "One minute left.", "status": "said" }],
    "before": "m2"
  },
  { "path": ["debate", "$messages", "m2", "$text"], "append": " places." },
  { "path": ["debate", "$messages", "m2", "$status"], "set": "said" },
  { "path": ["debate", "$say", "$off"], "remove": true }
]
```

### 5.5 Why not JSON Patch

RFC 6902 does much of this and is not used, for three reasons. It names an item of a list by its position alone, where a row is named by its `id`, which holds while other rows come and go. It has no way to add text to a string, so a reply that is being written would be sent whole at every word. And it names a node by a JSON Pointer, one string with its own escapes, where a path here is a sequence of steps that needs none.

## 6. Requests

Three requests are always there: read, act and check. A server MAY answer three more: watch (6.8), and scenes and shape (6.9); its binding says how a reader learns that it does not. Each request is described here by its members. A binding says how they are written (section 8).

Every request is made as one seat. A server answers a seat only what that seat may see, and takes from it only what that seat may do.

### 6.1 Read

| Member | |
| --- | --- |
| `address` | The scene to read. |
| `since` | Optional. The version the reader holds. |
| `wait` | Optional. A number of seconds the server may hold the request. |
| `settled` | Optional. `true`: answer once nothing more is coming (6.4). |
| `part`, `last` | Optional. The reader wants one part of the scene, or long lists shortened (6.6). |

The answer is one of:

**The whole tree.**

```json
{ "version": "v17", "tree": { … } }
```

**A difference** from the version the reader holds:

```json
{ "version": "v18", "since": "v17", "changes": [ … ] }
```

**Another address.** The scene to read is elsewhere, and the reader reads there:

```json
{ "moved": "/orders" }
```

**A refusal** (6.3): there is no scene at the address, or this seat may not read it.

Rules:

- Without `since`, the server answers the whole tree.
- With `since`, the server answers a difference from that version, or the whole tree. It answers whole where it no longer knows that version. A reader MUST accept either.
- Where nothing changed, the answer is a difference with no changes, its `version` the same as its `since`.
- With `wait`, a server that would answer "nothing changed" MAY hold the request for up to that many seconds and answer as soon as something changes. When the time is up it answers "nothing changed". A server MAY answer sooner than asked.
- With `settled`, the server holds the request while more is coming (6.4) and answers as soon as nothing is, whether or not anything changed, or when `wait` is up. It does not go on holding a read for a change once the scene is not busy.
- `wait` may be a fraction. A read with `settled` and no `wait` is held for as long as the server allows.
- A refused read is the answer that has a `sentence` and none of `tree`, `changes` and `moved`.
- Two addresses are the same scene only where they are the same string.
- Each scene is read on its own. A seat that follows several scenes is given no promise that the versions it holds of them are of one moment: one may show what another does not show yet.

A server need keep nothing for a reader between requests. What it does keep only makes its answers smaller: a reader that has lost everything reads the address whole and is where it was, and a server that has lost everything answers the next read whole.

### 6.2 Act

| Member | |
| --- | --- |
| `address` | The scene the action is in. |
| `path` | The action's name (3.8). |
| `input` | Optional. The action's arguments, an object that fits its `input` schema. Left out, it is an empty object. It is plain JSON with nothing escaped, as every schema is. |
| `at` | Optional. The version the seat had read when it chose the action. |
| `part`, `last` | Optional. With `at`: the view the seat holds (6.6). |
| `key` | Optional. A string the seat makes for this one act, so that the act sent again is not done twice. |

The answer says that the action was taken:

```json
{ "taken": true, "version": "v19" }
```

or refuses it (6.3).

An answer that the action was taken may also carry:

| Member | |
| --- | --- |
| `value` | What the action returned: data, written as it is (section 4). The action's `output` describes it. |
| `moved` | The address the action took the seat to. The seat reads there. |
| `since`, `changes` | A difference from `at` to `version`. Only where the request gave `at`. |
| `part`, `cut` | Where the request gave `part` or `last` and the answer carries `changes`: what the view leaves out now (6.6). |
| `busy` | `true`: more is coming (6.4). |

Rules:

- **"Taken" means the server has recorded the action. It does not mean that everything the action causes has happened.** What it causes shows in the state, then or later. A seat that needs the outcome reads the scene again, with `settled` where it wants to wait for it.
- `version` is the scene's version once the action was recorded. It is absent where the seat can no longer read the scene, as after an action that deletes it; the answer then usually says `moved`.
- An act at an address whose read would answer `moved` is refused with the code `gone`, and the refusal MAY carry `moved`.
- Where the whole tree is smaller than the changes, `changes` is one `set` at the empty path.
- Where the answer carries `changes`, applying them brings the seat from `at` to `version`. Where it does not, the seat still holds the tree at the version it had, and reads from there.
- A seat applies an act's `changes` only where their `since` is the version it holds. A seat that read again while the act was under way, as a held read does, may hold another version by then; it drops the changes and reads from the version it holds.
- A server MUST refuse an action that is off, with the action's `off` sentence.
- A server MUST refuse an action whose `input` does not fit its schema, and SHOULD say which arguments and why (`issues`, 6.3).
- A server MAY refuse an action whose `at` is not the scene's version now, where what the seat chose on has changed. Which changes count is the server's judgment.
- **A key.** A seat whose answer was lost does not know whether its act was taken. It sends the same act again with the same `key`. A server that keeps keys answers it with the answer it gave the first time, and does not do the action again. An act sent again while the first is still being done is answered once the first is, with the same answer. It refuses with the code `invalid` an act whose `key` it keeps for another act of that seat, one with another address, path or input. How long a server keeps a key is its own choice, and a server that keeps none does an act each time it is sent. A binding MAY say how a server tells a seat that it keeps keys, and for how long.

### 6.3 Refusals

A refusal is an answer, not a failure of the protocol. It is given to a read, an act or a check alike:

```json
{
  "taken": false,
  "sentence": "The order is already paid.",
  "code": "off"
}
```

| Member | |
| --- | --- |
| `taken` | `false`. On a refused act only. A refused check has `"ok": false` in its place. |
| `sentence` | Why, in words a person can read. Always there. An action that is off is refused with its `off` sentence. |
| `code` | Optional. One word for a program. |
| `issues` | Optional. An object from the name of a top-level argument to one sentence, for each argument that did not fit or that the action does not take. A problem inside a nested value is said under the argument that holds it. A problem with the arguments as a whole is said in `sentence` alone. |

A refused read has `sentence`, and `code` where there is one, and no `taken`. The `sentence` of a refusal says everything its `issues` say, so a reader that goes by the sentence loses nothing.

Codes this document defines:

| Code | |
| --- | --- |
| `off` | The action cannot be done now. |
| `invalid` | The arguments do not fit. `issues` says which. |
| `gone` | Nothing is at that address or path now, the path names no action, or it is not an action's name. |
| `stale` | What the seat chose on has changed since `at`. |
| `forbidden` | This seat may not do or read that. |

A server MAY give another code. A reader that does not know a code goes by the sentence.

### 6.4 More is coming

An answer to a read or an act MAY carry `"busy": true`. It is `true` or it is absent. It says that work is under way now that may change the scene without any seat acting: a reply that is being written, an action that is still running.

It is the one sign a seat needs to wait for an outcome without knowing the app. A seat that acted and wants what follows reads with `settled`, and is answered when `busy` is no longer so.

`busy` is said by an answer, as the server knows it at that moment. It is not part of the tree, and a reader cannot work it out from the last tree it was given. A read that is answered with no changes and no `busy` says the work ended and changed nothing.

Busy is work under way now. A scene is not busy while it waits for a time (a turn's sixty seconds, a clock, a game's world stepping) or for a seat to act, though it will change when that comes. Otherwise `settled` would wait out every timed turn.

A server SHOULD say `busy` wherever it knows of such work. Its absence is not a promise that nothing will change.

`busy` ending does not move the version, since it is not part of the tree. So a read that waits for a change (6.1, `wait`) is not answered when the work ends and changes nothing; only a read with `settled`, or a binding's stream, says so. A seat SHOULD NOT take what a busy scene does not show yet as absent: a reply that has not come, or a row that is not there yet, may be on its way. A model above all waits with `settled` before it acts on what is missing.

### 6.5 Check

A check asks what an act would be answered, and does nothing.

| Member | |
| --- | --- |
| `address` | The scene the action is in. |
| `path` | The action's name (3.8). |
| `input` | Optional. The arguments so far. |

The answer is `{"ok": true}`, or the refusal the act would get (6.3) with `"ok": false`.

It is what a person's face asks while a form is being filled, since the server keeps no form between requests: the face keeps what was typed, and asks.

An app that does want a form kept on the server, a draft that outlives a device or that several people fill, shows the draft as state in the scene, with actions that change it and one that submits it. Each change is then answered as any act is, with its `issues`, and no check is needed for it. A check is a request of its own, and not a flag on an act, so that a server answers it on purpose and nothing that an act would set in motion runs.

Rules:

- A check MUST change nothing that any seat can see.
- A server MUST answer a check with at least what it can know without doing the action: that the action is off, and which arguments do not fit its `input`.
- `{"ok": true}` is not a promise. An act may still be refused for a reason that only doing it finds.
- A check may be made with arguments missing. The answer's `issues` then name them too, and the face decides which to show.
- An answer MAY carry `input`: the action's schema as it would be with these arguments, where one argument's choices depend on another.

### 6.6 A read of one part

A scene may be larger than a reader can take. A model's host caps what one answer may hold, and a long conversation read whole passes it. So a read MAY ask for less than the scene, with two members.

| Member | |
| --- | --- |
| `part` | A path (3.8) of string steps to a node. The reader wants that node and what is under it. |
| `last` | A whole number above zero. Every list of rows that is longer is given by its last rows, that many. |

**What is answered is still a tree.** It is the scene's tree with parts left out, and it is called a **view**:

- With `part`, every group or named part on the way down holds only the member that leads on, and every list of rows on the way holds only the row that leads on, which keeps its `id`. A named part on the way keeps its name. The node that `part` names is whole.
- With `last`, every list of rows in what is left that has more rows than that holds only its last ones.

So a view fits section 3. A row has its `id`, an action has its name, and the path to anything in a view is the path it has in the scene. A reader applies a difference to a view as to any tree. One thing differs: a named part on the way may lack a member that section 7 says is always there.

The answer says beside the tree what was left out:

```json
{
  "version": "v31",
  "tree": { "$": "group", "members": { "desk": { "$": "conversation", "messages": [ … ], "say": { "$": "action", … } } } },
  "part": ["desk"],
  "cut": [{ "path": ["desk", "$messages"], "count": 240 }]
}
```

| Member | |
| --- | --- |
| `part` | The `part` that was asked for. There whenever the request gave one. |
| `cut` | Each list that was shortened: its `path`, and `count`, the number of rows it has in the scene. Absent where none was. |

Rules:

- **A version names the scene's state,** as always, and not the view's. A view is fully said by the version, the `part` and the `last`.
- **A difference is between two views.** A reader that reads again gives `since` with the same `part` and `last`, and the changes it is answered take the view at `since` to the view now. A change outside the view is not sent. A row that has left the last rows is taken out and one that has come is put in, said as a writer says any change (5.3). So no change names a row the reader was not sent.
- A difference between two views MAY have no changes and a `version` that is not its `since`: the scene changed outside the view. A server SHOULD hold a read that waits (6.1) until the view changes.
- An answer that carries `changes` carries `part` and `cut` as they are now.
- A reader that changes `part` or `last` reads without `since`.
- Where `part` names nothing, or goes into an action, the read is refused with the code `gone`. A `part` that is not a list of strings, or a `last` that is not a whole number above zero, is refused with the code `invalid`.
- An act that gives `at` MAY give `part` and `last` as well. The changes it is answered are then between the two views.
- A list that is not a list of rows is never shortened: its items have no name that holds while others come and go.
- A server that does not know these members answers the whole scene, and a reader that asked for a `part` can tell: the answer has none.

Not here yet: a way to ask for the rows in front of the last ones, and anything for one long string.

### 6.7 Named here, not defined yet

One more thing is expected, and a binding SHOULD leave room for it. It is not part of version 0.

- **An answer of nothing:** a seat saying that it has read a version and does nothing, for a server that steps only when the seats it asked have answered, as a test's clock does.

### 6.8 Watch

A watch asks to be told each time a scene changes, for as long as the seat wants, with no read sent again.

| Member | |
| --- | --- |
| `address` | The scene to watch. |

It is answered at once as a read without `since` is (6.1): the whole tree, another address, or a refusal. Each time the scene's version moves after that, the server sends the seat a **notice**, unasked: the answer a read of the address would be given now. The watch lasts until the seat stops it, or until the binding's connection ends.

Rules:

- A notice is sent only where the version moved, and each notice names a version other than the last one the seat was told. A state that comes back may come back with its old version (5.1), so a notice may name a version told before, but never the one told last. A server MAY send a difference from the version it last told (5.2) in place of the whole tree, and a reader MUST accept either.
- Notices of one watch come in the order of the versions they name.
- A watch whose first answer is not a tree (a refusal, another address) watches nothing, and needs no stopping.
- A notice is what the watching seat may see, as any answer is.
- A server that offers watches tells a watch of every change it knows of: an action taken by any seat, and a change from outside the app's seats, such as a clock or another program, where it knows of it.
- Where the scene can no longer be read by the seat, the notice is that read's answer, a refusal or another address. The watch goes on: where the scene can be read again, the next notice is its tree.
- Only a binding that lets the server send what is not asked for carries a watch (section 8). Elsewhere a reader that follows a scene reads it again, with `since` and `wait` where the server holds reads.

A watch says nothing of `busy` (6.4): a scene that is busy and changes nothing sends no notice.

### 6.9 The scenes and their shapes

Two requests describe an app rather than one scene. Neither has members, and neither is made as a seat: what they answer is the same for every seat.

**Scenes** lists the scenes the server describes ahead of a read, each by a unique name and a concrete address or an
address template:

```json
{ "scenes": [
  { "name": "home", "address": "/" },
  { "name": "order", "address": "/orders/{number}", "params": { "number": { "type": "integer" } } }
] }
```

In a template, each parameter occupies a whole path segment and each name appears once. A name starts with a letter
or underscore and uses ASCII letters, digits and underscores. `params` maps these names to JSON Schemas. A name in `params` that the template does not hold is a **query parameter**: optional, given in the address's query as `name=value` (`/orders?status=open`), and never what chooses the scene. A query that names anything else, names a parameter twice, or gives a value that does not fit addresses no scene. A parameter
with no schema is a string. Every parameter supplies a value in the concrete address, such as `/orders/42`. The
server MAY list other addresses only by links. A seat uses concrete addresses in requests and receives concrete
addresses in links. A listed scene may still be absent or refused to the seat.

**Shape** says, for each listed scene, what its tree can hold and offer, as far as the server knows ahead:

```json
{ "shape": [{ "name": "increment", "address": "/increment", "tree": { "type": "object", … }, "actions": { "increment": { "path": ["increment"], "input": { … } } } }] }
```

| Member of a scene's shape | |
| --- | --- |
| `name`, `address`, `params` | As `scenes` gives them. |
| `tree` | A JSON Schema of the scene's tree as section 4 writes it, with each node as an object whose `$` is a constant. |
| `actions` | Each action the server knows the scene can offer, by a key made of its path's steps joined by `.`, with `[]` after a list's key where a row's `id` is: `items[].remove`. Each has `path`, its steps with `null` where a row's `id` goes, and the fields an action says of itself (3.5) but `off`, which only the tree can say, now. |
| `unknown` | In place of `tree` and `actions`, where the server cannot say the scene's shape ahead: why, as a sentence. |

Rules:

- **The shape is the same for every seat.** It says what could exist, never what a seat may do: a server refuses what a seat may not do whatever the shape showed. So an app keeps out of a shape what is not for all to know.
- Every tree a server gives at a scene's address fits that scene's shape, where it has one, but for what the shape could not know ahead: inside a named part or a row, a tree MAY hold members and actions the shape does not show, such as a conversation's `say` that comes when the conversation opens, or the actions of rows in a list that was empty when the shape was made. A template's shape applies across its concrete addresses.
- **A shape MAY grow.** A server MAY add to it what it has since seen, and a reader that finds an action in a tree that the shape does not list takes it by its path as any other. Nothing a shape listed is taken out of it.
- A reader uses the shape to know a scene before reading it: to make a typed client, an API's document, or a list of tools.

## 7. The named parts

Each is written with the members below, in the order of its table, which puts `id`, `title` and `description` first where it has them, and then the app's own members in the app's order (4.1). A path names each of its members with `$` in front of its name (3.8). Where a member is said to hold a node or nodes, it holds them as section 4 writes them; every other member holds data. A named part MAY hold other members, the app's own, each a node (3.6).

### 7.1 `conversation`

Messages said, and the actions by which a seat takes part.

| Member | |
| --- | --- |
| `id` | Optional. The conversation's own, where a scene holds several or puts another in its place: a face keeps what a person was typing for the conversation with that `id`, and starts afresh for another. |
| `title` | Optional. The conversation's words as a face shows them, as a heading: "Desk", or a thread's subject. |
| `description` | Optional. What the conversation is for, as one sentence in the app's words. |
| `messages` | A list of messages (below), each with its `id`: data, a step at it naming a message by its `id`. Always there. |
| `open` | `false` once the conversation has ended: no message can be said in it and none is coming. Absent or `true` otherwise. |
| `multiline` | Optional boolean. When true, Enter starts a paragraph and a Send control submits the composer. Ordinary chat sends on Enter. |
| `say` | An action, a node, that says a message. Its `input` requires a string named `text`, the message's words, and MAY declare additional arguments. Absent where this seat cannot speak here at all. |
| `approvals` | A list of `approval` parts waiting for this seat's answer, each a node. |
| `error` | Why the conversation has stopped, as a sentence, where it stopped on a failure that left no message. Absent otherwise. |
| `floor` | Optional. Who is asked to speak while a turn is open: data, an object with optional `speakers` (a list of names, in turn order), optional `serial` (`true` when they speak one at a time in that order), and optional `only` (where a message said on this turn is not for everyone, who it is for, in words). Absent when no turn is open. |

A message:

| Member | |
| --- | --- |
| `id` | The message's own. |
| `text` | Its words. |
| `status` | `writing`, `said`, `failed` or `cut`. |
| `speaker` | Who says it, as a name. Absent on a message that no one says, such as an announcement. |
| `reason` | On a `failed` or `cut` message, why, as a sentence. |
| `own` | `true` on a message this seat said. |
| `only` | On a message that is not for everyone, who it is for, in words. A seat that answers such a message knows from this that it was spoken to apart. |
| `ai` | `true` on a message a model said. |

Rules:

- **A reply is a message from its first word.** While it is `writing`, its `text` usually grows, by `append` changes (5.2). A server MAY also set it whole, as when the finished words stand over what was shown while they came.
- A message keeps one `id` from its first word to its end.
- A message's `status` changes at most once, from `writing` to one of the other three. `said`: it was finished. `failed`: it could not be finished. `cut`: it was stopped on purpose. A `failed` or `cut` message keeps the words it had. Once its `status` is no longer `writing`, a message's `text` does not change.
- The list's order is the order to read the messages in. A message may be put in front of one that is still being written (5.4).
- **`open` and `say` say different things.** `say` with `off` is "not now", for example not this seat's turn. `open` being `false` is "never again". A seat that waits for its turn stops waiting when the conversation is no longer open.
- A conversation says nothing of its own about being busy. Whether more is coming is said for the scene (6.4), and a message that is `writing` shows it.
- A conversation promises nothing about how long a message stays. A server takes a message out with `remove` (5.2).
- **The floor and the conversation's own controls.** `floor` tells a face and a seat who is asked to speak now, and whether what they say goes only to some seats. Any other controls and state of the conversation — such as `pass`, `skip`, `compact`, `retry`, `leave`, `readAloud`, `stopReading`, `unread`, or a `voice` group of live controls and actions — are the app's own members (3.6), each a node, which a face draws with the conversation.

A seat that wants only finished messages waits for `said`. One that reacts sooner, to show the words as they come, can.

### 7.2 `approval`

A question put to this seat, waiting for its answer.

| Member | |
| --- | --- |
| `id` | The approval's own. |
| `title` | Optional. Its words as a face shows them, over its question. |
| `description` | Optional. More on what it asks, as one sentence in the app's words. |
| `summary` | What it asks, as a sentence. |
| `parts` | Optional. Each proposed change the approval asks about, in order: data, a list of objects, each with `op` (the operation's name), optional `description` (what it does, as one sentence), optional `input` (its arguments, JSON), and optional `outcome` (`executed`, `failed`, `uncertain`, `left-out` or `not-run`, or an object with `status` and optional `result` or `reason`). |
| `changed` | Optional. Fields a part would change that moved while the approval waited: data, an object from each field's name to its value now. |

A face shows each item of `parts` and any `changed` values above the approval's answers. Its answers are the actions it holds, the app's own members (3.6), for example `yes`, `no`, `reply`, `withdraw` and `reconcile`.

### 7.3 `field`

A value the seat can change in place.

| Member | |
| --- | --- |
| `title` | Optional. Its words as a face shows them. Where it is absent, a face uses the field's key. |
| `description` | Optional. What the value is, as one sentence in the app's words. |
| `value` | The value now: data. |
| `set` | An action, a node, that changes it. Its `input` has one argument, `value`. |

### 7.4 `image`

| Member | |
| --- | --- |
| `title` | Optional. Its words as a face shows them, as a caption's heading. |
| `description` | What the picture shows, in words. Always there, since a model, a program and a face without pictures have nothing else. |
| `src` | Optional. Where the picture is: a URL. |

### 7.5 `link`

Another scene that the seat can open.

| Member | |
| --- | --- |
| `title` | Its words as a face shows them. Where it is absent, a face uses the link's key. |
| `description` | Where it leads, as one sentence in the app's words. |
| `to` | That scene's address. Always there. |

A link is state. Opening it is a read of its address (6.1) and changes nothing. What changes something is an action.

### 7.6 `sidebar`

A region that keeps its content in view while the rest of the scene scrolls.

| Member | |
| --- | --- |
| `value` | The content of the sidebar: a node. Required. |
| `beside` | A boolean. Absent or `false` places the sidebar above or below the main area. `true` places it to the left or right. |
| `after` | A boolean. Absent or `false` places the sidebar before the main area (above or left). `true` places it after (below or right). |
| `narrow` | An optional boolean. With `beside: true`, `true` requests a narrower sidebar. Absent or `false` requests the usual width. Top and bottom bars size to their content with either value. |
| `current` | Optional string. The ID of the current row in `value`. A face marks the matching row, independently of keyboard focus. With no match or no current ID, it marks none. Selection leaves the row’s actions and links available according to their usual rules. |

A face that draws regions lays out a list of sidebar items in order, across a top or bottom bar or down a left or right sidebar. Default presenters center the sidebar content horizontally within its region.
A single node, such as a conversation, occupies the region itself. Paths into the content pass through `$value` (3.8).

When a group has several sidebars, the face places them in group order, each in the space left by the preceding sidebars.
For example, a mail scene can give the folder sidebar first, the thread sidebar second and the conversation third.

```json
{ "$": "group", "members": {
  "folders": { "$": "sidebar", "value": { "$": "list", "items": [{ "$": "link", "title": "Inbox", "to": "/inbox" }] } },
  "threads": { "$": "sidebar", "beside": true, "narrow": true, "value": { "$": "list", "items": [{ "$": "link", "title": "Friday rehearsal", "to": "/threads/1" }] } },
  "conversation": { "$": "conversation", "messages": [] }
} }
```

The folder bar spans the top. The thread list sits on the left beneath it, beside the conversation.

### 7.7 `data`

JSON that the protocol does not read into nodes: a chart's points, a map's shapes, a game's board. The app's own drawing takes it whole, a program or a model reads the JSON, and a face that cannot draw it shows its words.

| Member | |
| --- | --- |
| `title` | Optional. Its words as a face shows them, in place of its key. |
| `description` | What it is, as one sentence in the app's words. A face that does not draw it shows this. |
| `value` | The JSON, as it is: data. Required. |

No path goes inside `value`, so `data` holds no action and no part, and a change to it sets `$value` whole.

```json
"route": { "$": "data", "title": "Route", "description": "The delivery route, as points.", "value": [[52.1, 4.3], [52.2, 4.4]] }
```

## 8. Bindings

A binding says how the requests of section 6 are written; a transport carries what it writes. A binding of messages rides any transport that carries them: a process's input and output, HTTP, a socket. A binding written in HTTP's own methods, paths and statuses rides only HTTP. Each binding is a document of its own, a working draft:

- **[Messages](bindings/messages.md):** each request a JSON object named by its one member, `{"id": 1, "read": {"address": "/"}}`, and each answer the protocol's own with the request's `id`. It carries every request of section 6, a watch's notices included where its transport can send them.
- **[HTTP](bindings/http.md):** a scene is a resource at its address, read with a `GET`, and each of its actions a resource under it, taken with a `POST` whose body is the action's arguments. A refusal is a problem document (RFC 9457). An OpenAPI document is made from the scenes' shapes (6.9).
- **[HTML](bindings/html.md)** presents the scene as a page. Links read scenes and native forms post actions with their arguments and version. A successful submission redirects to a new read.
- **[The Model Context Protocol](bindings/mcp.md):** four tools that are the same in every app carry read, act and check, so that a model in any host reads a scene and acts in it. A server may add a fifth, `show`, which draws the scene for the person in the conversation as an MCP App, where what they do goes through the same four tools.
- **[WebMCP](bindings/webmcp.md):** a page registers the open scene's actions as its tools, and takes them back as the scene changes, beside three that are always there: read the scene, open another, and act by a path.

## 9. Conformance

A server conforms when:

- every tree it gives fits section 3 and is written as section 4 says;
- every difference it gives, applied to the tree at the version it starts from, gives the tree at the version it names, but for the place of a key that reads as a whole number;
- it answers read, act and check as section 6 says, and watch, scenes and shape as 6.8 and 6.9 say where it answers them;
- every tree it gives at a scene's address fits that scene's shape, where it gives one.

A reader conforms when:

- it keeps every group's order, as section 3.3 says;
- it applies a difference as section 5.3 says, or reads whole;
- it treats a named part it does not know as a group, does not act on a field of an action that it does not know and keeps it, and ignores a member of an answer that it does not know;
- it names an action by its path, as a sequence of steps.

## Appendix A. Earlier work

This appendix is informative. No one part of this protocol is new; each has been proposed before. What seems new is their being one thing: one tree per scene, read alike by a person, a model and a program, with the reason an action cannot be done now and the differences that follow a change reaching every reader.

- **A view's state apart from its drawing.** Fowler's Presentation Model (2004) and Gossman's Model-View-ViewModel (2005) hold what is so and what can be done apart from how it looks. Both stayed inside one program: a pattern, never a format another reader could fetch.
- **One model, drawn for people and served to machines.** Naked Objects (Pawson and Matthews, 2002) generated the interface from behaviourally complete objects. Its form on the wire, Restful Objects (Haywood, 2012), is the nearest earlier work: it lists an object's actions, gives a `disabledReason` for one that cannot be used now, and checks arguments without acting. Its unit is one domain object rather than a scene, it has no way to follow a change, and it was not made for a model.
- **State that carries what can be done next.** Fielding named hypermedia as the engine of application state (2000). Siren, HAL with HAL-FORMS, Hydra and Mason carry actions in JSON; OData advertises the actions available on an entity now, without a reason, and can say what changed. None has a contract for drawing, and none was built for a model.
- **The same parts, one at a time.** GitHub's GraphQL API gives the reasons a viewer cannot update a thing; Laravel Precognition validates without acting; Phoenix LiveView follows a page by differences; XState offers a machine's events to a model through WebMCP. Each shows a part is wanted; none puts them in one description for more than one kind of reader.
- **Describing an interface once, for many contexts.** CAMELEON (Calvary and others, 2003), UsiXML (2004) and the W3C's model-based UI work (Note, 2014) refine tasks into interfaces for each context, for a generator at design time. Here the reader is any reader, at run time, and the tree is the live scene.
- **The agent years.** MCP Apps (2025) draws a person's interface inside a model's chat; A2UI (2025) lets an agent describe an interface for a client to draw; AG-UI (2025) streams events between an agent and a front end; WebMCP (2025) lets a page register tools beside its interface, kept in step by hand. Agent-Native (2026) exposes a capability once to every surface, its unit being the action. Dialup (2026) gives one page as HTML and as a model's `read_scene`, with availability flags but no reasons, check or differences. CI4A (2026) measured what giving an agent each component's state and actions is worth. Browser agents read the accessibility tree, the nearest thing to a scene that existed.

| | state | actions | why not | changes |
| --- | --- | --- | --- | --- |
| Presentation Model | ✓ | ✓ | – | – |
| Restful Objects | ✓ | ✓ | ✓ | – |
| Siren, Hydra | ✓ | ✓ | – | – |
| OData | ✓ | ✓ | ~ | ~ |
| Accessibility tree | ✓ | ✓ | – | – |
| Dialup | ✓ | ✓ | ~ | ~ |
| Libretto | ✓ | ✓ | ✓ | ✓ |

"Why not" is an action that is there but cannot be done now, with a sentence; "changes" is following the scene by small differences; "~" is in part. No column is Libretto's alone.

Sources, read 4 December 2026: martinfowler.com/eaaDev/PresentationModel.html; ics.uci.edu/~fielding/pubs/dissertation/; github.com/restfulobjects/restfulobjects-spec; github.com/kevinswiber/siren; hydra-cg.com/spec/latest/core/; docs.oasis-open.org/odata/odata/v4.01/; doi.org/10.1016/S0953-5438(03)00010-9; w3.org/TR/2014/NOTE-mbui-intro-20140107/; blog.modelcontextprotocol.io/posts/2025-11-21-mcp-apps/; github.com/ag-ui-protocol/ag-ui; webmachinelearning.github.io/webmcp/; builder.io/blog/introducing-agent-native; github.com/SouichiroTsujimoto/Dialup; arxiv.org/abs/2601.14790; github.com/microsoft/playwright-mcp.
