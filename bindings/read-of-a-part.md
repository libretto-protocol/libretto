# A read of one part: a proposal

A proposal for the author, not accepted and not in the spec. 4 December 2026. For [spec.md](../spec.md) section 6.6 and open question B4.

## 1. Why

A host caps what one tool's answer may hold. Of the hosts whose documents were read for [the binding](mcp.md), one warns at 10,000 tokens, stops at 25,000 unless set otherwise, and puts an answer over 50,000 characters into a file in its place. Another takes about 150,000 characters. A long talk read whole passes the first of these within an hour of use, and a model that is cut off in the middle of a tree has a tree it cannot read.

Agreed in direction: a read names a path and is answered by that part, and a long list is given by its count and its last rows. Two things were open: how a shortened list is written, and what a difference means for rows the reader was never sent.

## 2. The proposal

A read (spec 6.1) takes two more members.

| Member | |
| --- | --- |
| `path` | Optional. A path (spec 3.6) to a node that is not an action's field. The reader wants that node and what is under it. |
| `last` | Optional. A whole number above zero. Every list of rows that is longer is given by its last rows, that many. |

**What is answered is still a tree,** and this is the whole of the idea. It is the scene's tree with parts left out, and it is called a **view**:

- With `path`, every group on the way down holds only the key that leads on, and every list of rows on the way holds only the row that leads on. The node the path names is whole.
- With `last`, every list of rows in what is left that has more rows than that holds only its last ones.

So a view fits spec section 3. A row has its `id`, an action has its name, and the path to anything in the view is the path it has in the whole scene. A reader, a face and the library's own code read a view as they read any tree.

The answer says what was left out, beside the tree:

```json
{
  "version": "v31",
  "tree": { "desk": { "$": "talk", "lines": [ … the last 20 … ], "say": { "$": "action", … } } },
  "path": ["desk"],
  "cut": [{ "path": ["desk", "lines"], "count": 240 }]
}
```

| Member | |
| --- | --- |
| `path` | The path that was asked for. There whenever the tree is a view by a path. |
| `cut` | Each list that was shortened: its path, and `count`, the number of rows it has in the scene. Absent where none was. |

A reader that does not know `path` and `cut` ignores them (spec 9) and holds a tree that is true as far as it goes: nothing in it is wrong, and some of the scene is not in it.

**A version still names the scene's state,** not the view's. A view is fully said by the version, the `path` and the `last`.

**A difference is between two views.** A reader that reads again gives `since` with the same `path` and `last`, and the answer's changes take the view at `since` to the view now:

- A change outside the view is not sent.
- A row that has left the last rows is a `remove`, and a row that has come is an `insert`, like any other.
- An answer that carries changes also carries `cut` as it is now.

So the second open question does not arise: no change ever names a row the reader was not sent, because what is compared is what the reader was sent. A server that no longer knows the tree at `since` answers the view whole, as it does for any read.

A reader that changes `path` or `last` reads without `since`.

**Where the path names nothing,** the read is refused with the code `gone`.

## 3. What is left open inside it

- **Rows before the last ones.** A member that names a row, so that the answer holds the rows in front of it, would let a reader go back through a long talk. It is left out until something needs it: a model in a talk needs the end of it.
- **A list that is not a list of rows** is never shortened here, since its items have no name that holds while others come and go. An app whose long list should be shortened gives its items an `id`.
- **A long string** (a document as one value) is not helped by this.
- **An act's answer.** An act that gives `at` is answered with changes of the whole scene today. A reader that holds a view would need to say its `path` and `last` on the act too. Proposed: an act takes the same two members, and they mean the same.
- **A server that does not know the members** answers the whole scene. A reader that asked for a view can tell: the answer has no `path`.

## 4. In the binding

The `read` tool takes `path` and `last` as they are. Two rules are the binding's own:

- A server has a `last` it uses where a model gives none, chosen at set-up, 30 where nothing is chosen. A model that wants a whole list asks for a larger number.
- A server has a greatest size of answer, chosen at set-up, 40,000 characters where nothing is chosen. A read whose answer would pass it is refused with the code `large`, and the sentence names the scene's top keys with the size of each, so the model reads one of them by `path`.

## 5. What it would change

- **The spec:** two members of a read and two of its answer in 6.1, the same on an act in 6.2, and section 6.6 loses its first point.
- **The library:** one function that makes a view from a tree, used by the simple server before it compares. `apply`, the reader and the conformance suite work on a view as they are, since a view is a tree. The reader's client learns to hand back `path` and `last`.

Not measured: what making a view costs on a large tree. Nothing of this is built.
