# Decisions and open questions

For [spec.md](spec.md), working draft, version 0. 4 December 2026.

Three lists: what the author decided, what was adopted on the author's instruction, and what is left for a later version. The work still to do is in [ROADMAP.md](ROADMAP.md). Vili is the platform of apps in whose engine the design was worked out. The letters and numbers (A6, B4) are kept from the first list of questions, so earlier notes that cite them still find them.

The draft was reviewed once against Vili, on 4 December 2026. The five kinds of change were found to say every change that engine makes. Three rules broke and were rewritten (A16, A17, A18), and the meaning of `busy` and the members of a talk changed (A6, A10).

## 1. Decided by the author

Each on 4 December 2026.

1. **One tree.** State and actions are one tree in the app's order, not state beside a list of actions. An action sits inside what it is about, and a change stays where it happens.
2. **An action is named by its path,** carried as a sequence of steps, a row by its `id`.
3. **A name says what a part is and adds no way of reading or acting.**
4. **The protocol is defined on a data model, with JSON as its one required encoding.** Another encoding is a binding added later. A measurement of CBOR and MessagePack on real views recommended staying on JSON: it was the fastest wherever it was timed, and binary's saving in size went away once compressed.
5. **A key that leads to an action is never `$` and never reads as a number, and a group is an ordered map.**
6. **The tree is the format,** for every seat: a person's face, a model, a program.
7. **A link is a part of its own.**
8. **One read serves a single request and a live session.** A read names the version the reader holds and is answered by the whole tree, a difference or "nothing changed"; the same read held open is how a reader follows a scene. What a session needs to go on (an address, a history, a version) is the reader's to keep.
9. **An action's answer says it was taken, and its effects may land later.**
10. **An action keeps its title** in the tree.
11. **The draft's own choices are adopted wherever its writer was confident,** and only those its writer was torn on come back to the author.
12. **The name is Libretto, published as `@viliai/libretto`** on npm, from `github.com/viliai/libretto` (decided 5 December 2026). The scope keeps it apart from an open-source toolkit for browser automation with AI agents that is also called Libretto. The media type's working name, `application/vnd.libretto+json`, is still to be settled before it is registered.
13. **The licence is Apache-2.0** (decided 5 December 2026), for the library and the specification alike, in `LICENSE`. Its grant of patents is what a second implementer's lawyers ask about, and it gives no right to the names.
14. **The repository names Vili** as where the design comes from.
15. **A line says that a model said it** (spec 7.1): `ai`, in the talk for every app, so any face and any seat can tell.

Decided on 5 December 2026, in one discussion, to be built in this order:

16. **Talk and card leave the specification for extensions.** The core keeps action, field, image and link. `libretto.card` and `libretto.talk` are extensions, the second using the first for its questions; each has a document, a builder, a presenter for the web and one for the terminal. A reader that does not know one draws it as an ordinary group. They are published apart from the core. This replaces decision 15 and spec sections 7.1 and 7.2, and closes B6 (whose turn it is), B14 (who is here) and B13 (an answer of nothing): none of them is the protocol's. *Replaced by decision 23: talk and card stay in the core.*
17. **The words** (spec section 2): app, scene, address, seat, server, door, reader, presenter, map, `serve` and `mount`. A door is a way in to a server over one transport (HTTP, the Model Context Protocol, WebMCP), and the word replaces "binding" everywhere, the folder `bindings/` too. A presenter draws a scene for a person, for every scene or for one route or named part. "Face" and "channel" go: what was a face is `mount` with a presenter, and the web or the terminal is said as such. *Not taken on `main` (it belonged to the branch `serve-and-mount`, decision 23): a way in is still a binding, in `bindings/`, and the web and the terminal are faces.*
18. **`serve` and `mount`, one shape each.** `serve(app, doors)` runs where the app runs and opens it through each door it is given, each with its own required options (`http(nodeServer, …)`, `mcp(process, …)`); Node's own `createServer` stays in the developer's hands. `mount(place, { from, presenter, routes, parts })` runs where a person is: it reads through a door and draws with a presenter. Nothing is drawn by a default nobody named: the presenter is always given, even for the pages the HTTP door serves. *In part: `app.serve(target, binding, options)` and `mount(element, app, context, {presenter, scenes})` took other shapes; that a presenter is always given by name holds, by decision 40.*
19. **The presenters are `webPresenter` and `terminalPresenter`,** each able to draw any node, so that it can be the presenter of every scene or be handed back a part by a presenter of one route. *Replaced by decision 40: the terminal has two presenters, `cliPresenter` and `tuiPresenter`, beside `webPresenter` and `htmlPresenter`.*
20. **One import line.** Everything a developer uses comes from `@viliai/libretto`, under Node and in a browser alike. *Not taken: each part has an entry of its own (`/web`, `/react`, `/terminal`, `/fetch`, the format's tools), so a page takes only what it uses (README, Constraints).*
21. **The terminal stays,** with presenters as the web has them, and an action is printed where it is declared, a row's on its row, not in a list of commands at the end. *Holds, but for a row: a list's row actions are printed once under it, named by a row's number or `id`.*
22. **The showcase** shows the web with its presenter, with an app's own on one route, and with an app's own everywhere; a Raw tab shows Libretto's JSON as it travels, with an act written by hand and its changes, and the React client beside it, as another reader of that JSON; every sample shows the server's file and the page's apart. The shop loses its desk and is written to be read in one sitting. *Replaced by decision 25.*
23. **Talk and card stay in the core** (decided 5 December 2026, on the branch `scenes`), replacing decision 16, which only the unmerged branch `serve-and-mount` carried out. A conversation with a model is becoming as common in an app as a form, and Vili needs it: its AI members, Together and its Agent views. A talk says what a plain group cannot, the same way in every app: a line that grows as it is written, a status that changes once, `own`, `only` and `ai`; its questions are cards. Spec sections 7.1 and 7.2 stay, and decision 15 stands. B6 (whose turn it is), B13 (an answer of nothing) and B14 (who is here) stay closed: they are the app's own members. Where documents about talk were deleted with decision 16, they come back when the documents are updated. *Checked on 8 December 2026: none was deleted on `main`, and talk and card are documented in spec 7.1 and 7.2, the README and the SDK page.*
24. **Address parameters** (decided 5 December 2026). A template names whole path segments and a handler takes their
    values after its context. The library takes strings and safe decimal integers. Runtime schemas are explicit where
    a parameter is typed or constrained. Links and named object calls take parameter values and produce concrete
    addresses. A handler can return `refused` for a scene a seat cannot open. Templates and schemas are discoverable in
    `scenes` and `shape`. The author can supply representative `shapeParams`, and a refused example leaves the shape
    unknown. In HTTP the longest scene prefix wins, with literal segments first at equal depth. Equivalent templates
    are rejected, and a refusal does not fall through to another route.
25. **The showcase** uses the layout from `97580cc`. This replaces decision 22. A visitor selects Counter or Order,
    sees its app and server source, and uses the running app through an audience tab. Humans has the web presenters,
    Sys Admins the terminal, Programs the programming interfaces, and Models the model tools. The client source sits
    beside its output and one log records actions across the doors. Source editing follows the working clients.

26. **The custom React presenters** use live Objects. Opening a scene selects it inside the preview. React follows
    the object's version and calls actions and links as methods. The example uses opt-in refresh over HTTP messages.
    Action and link methods expose the current metadata needed to draw the controls.

27. **Transport-first targets.** A port, host or URL comes first. A binding name follows when needed. Messages is the
    default binding and terminal the default CLI engage mode. REST is the HTTP resource binding. Context belongs in
    options or the CLI flag. MCP engagement launches Inspector for an app module or an existing endpoint. REST
    engagement pairs an HTTP shell with Swagger UI. The HTML binding will serve pages and action forms with default
    or scene-specific server-side presenters.

28. **Two terminal presenters.** Interactive engagement opens the keyboard-driven TUI. Piped engagement uses the slash-command CLI, also available as `engage cli` or `engage terminal`. Both read scenes and take actions over the existing protocol, including over SSH with a terminal allocated.

29. **Presenter input memory.** The TUI shows action fields inline. Each action remembers its own arguments at its concrete scene address for the terminal session, or for the browser session when served as HTML. Increment and Decrement can therefore use different steps. The TUI keeps its button focused after a successful action. Tab visits all controls in order, arrows or `hjkl` move by row and column, and uppercase `H` opens help.

30. **Menus and talk placement** (6 December 2026). A `menu` keeps any scene node in view. Its `beside` and `after`
    flags both default to false. Lists run across a top or bottom bar and down a sidebar. The web presenter and TUI
    should draw a talk where the app places it. An app that wants its talk on the right puts it in a menu with both
    flags true. Wrapping an existing talk puts `value` in the paths to its actions.

31. **Composing a message** (6 December 2026). Keep the string argument `line` in `say` and allow the action's
    input schema to declare additional arguments. In the mail example, New mail asks for To, Subject and the body in
    any entry order. Sending opens the thread, whose Reply action asks only for the body. A talk can opt into
    `multiline: true` for paragraphs. Ordinary chat keeps Enter to send. In multiline editing Enter inserts a
    newline, a focusable Send button submits, and Ctrl+Enter also sends where distinguishable. In either mode a draft
    wraps and the field grows to a bounded height, then scrolls.

32. **Sidebar placement and width** (6 December 2026). The named part in decision 30 is now `sidebar`.
    Its optional `narrow` boolean requests a smaller side region. Across default presenters, a left or right
    sidebar takes 40% of the available width after the divider, or 20% when narrow. Top and bottom bars size
    to their content. The Shop receipt follows the same proportions.

33. **The mail example** (6 December 2026). Keep one mailbox in process memory as a list of message objects
    with id, thread id, sender, recipient, subject, body and timestamp. Start each run with three fixed sample
    threads, including one with two consecutive messages from the same sender. Sending appends a message locally.
    Restarting restores the seeds. POP3, IMAP and persistent storage are outside this example.
    The top bar offers Inbox, Drafts, Archive, Sent and New mail. The narrow left sidebar lists the selected
    folder's threads. Inbox initially selects its first thread. The main talk shows the conversation and accepts
    a reply. New mail takes To, Subject and Body in any order. Sending opens the resulting thread and makes it
    available in Sent. Save draft keeps an unfinished message in Drafts to reopen, edit and send in the same run.
    Archive moves a thread out of Inbox and leaves it readable in Archive. Since decision 46 the folder and thread
    are in the address (`/?folder=sent&thread=b`, New mail at `/compose`), the rows are links, and sending, saving and
    archiving take the seat on with `go`, so readers no longer move each other.

34. **Mail pane order and navigation** (6 December 2026). Mail declares its thread list first so it takes
    the full left edge. The folder bar spans the remaining width. The existing ordering rule is in spec 7.6.
    The TUI separates a horizontal bar with a rule. Left and Right or h and l move along its controls.
    Tab reaches talk actions and composer fields from the scene. Panes support forward, reverse and numbered focus.

35. **Current sidebar row** (6 December 2026). A sidebar may identify the current row of its list with
    `current` (spec 7.6). Mail marks the folder and thread independently. Keyboard focus can move anywhere
    while both remain marked. Its keyed conversation occupies the main region directly.

36. **Examples are the showcase's single source** (6 December 2026). Each app is one `app.ts` in its own folder
    beside a custom React `presenter.jsx`; one `server.js` takes the app module's path; `clients/` holds each
    door's code with its terminal command as the header. TypeScript gives the short-form actions' inputs; an action
    whose input TypeScript cannot say has a whole JSON Schema, never half of each. `*.types.json` is generated,
    not committed. The custom presenter runs in the browser only; server rendering of it waits.

37. **A state's words** (6 December 2026). `state(value, {title, description, format})`, each word optional, over
    data only; a plain value needs no `state`. The words travel in the shape (spec 3.7, 6.9). Faces use `title`
    as a value's label, and the MCP `read` tool adds the words of the values it returns. *Replaced by decision 41.*

38. **Busy** (6 December 2026). A scene handler returns `busy(tree)` while work it knows of is under way, as it
    returns `refused(...)`; the answer then says `busy`, and a read with `settled` is answered on the first reread
    without it. Runner-up, not taken: `busy(promise)` beside `changed` in an action's tools.

39. **Addresses with a query** (6 December 2026). A name in a scene's `params` that its address template does not
    hold is an optional query parameter. The path alone chooses the scene; links build the query and OpenAPI lists
    it. Runner-up, not taken: the raw query as the handler's third argument.

40. **Every presenter is named** (6 December 2026), as decisions 18 and 19 meant. Nothing draws without a
    presenter given by name: `webPresenter` to `present` and `mount`, `htmlPresenter` to `html()`, `cliPresenter`
    to the terminal session and `tuiPresenter` to the TUI, both through `mountTerminal` with its `mode`. Each is a
    map of renderers by kind and named part, so one's own is a spread with a renderer replaced; a whole scene drawn
    its own way stays under `scenes`. The command names the presenter of each `engage` mode, and its flag for
    whole HTML scenes is `--scenes`. Runner-up, not taken: decision 18's single-object `mount(place, {from, ...})`.

41. **Every node says its own words** (7 December 2026), replacing decision 37, B1 and B8. A key is a name, a step of
    the path of every action under it, so words that are not a name go beside it and never change a path. An action,
    a link and a talk have theirs already; a `field` gains a `title` and a `description`. A value, a group or a list
    is given words by the named part of its kind, `value`, `group` or `list` (spec 7.7), which holds it in `value`,
    `members` or `items` beside its `title` and `description`, and a value's `format`. The builders `value(v, words)`,
    `group(members, words)` and `list(items, words)` write that part, and given no words write the node as it is,
    as its short form does. Words are in the tree and travel in every read, so none need a shape and they may change
    from read to read. A path goes through the part (`order.members.pay`), as through a sidebar's `value`. A list's
    item is never one of these parts: it has no key whose words they would take. Runners-up, not taken: words in the
    shape (decision 37), which a server without shapes could not give; a `words` member beside the tree, which kept
    a value's words apart from an action's; one part for all three, whose name would say what was done to a node and
    not what it is.

42. **Every node has one form** (7 December 2026), replacing decision 41 where they differ. A title must never
    change the form of a tree, so every node is written alike, whatever it says: a value as
    `{"$": "value", "value": …}`, a group as `{"$": "group", "members": {…}}`, a list as `{"$": "list", "items": […]}`,
    each with its optional `title` and `description` and a value's `format` in itself; the top of a tree is a group.
    A row is a group whose `id` is its own, beside its members. A path names nodes, not JSON members: a step at a
    group is a member's key and at a list a row's `id`, so `["order", "pay"]` and `["items", "b7", "remove"]` hold
    whatever the encoding; a step that starts with `$` names a field the protocol defines (`["order", "total",
    "$value"]`, `["desk", "$say"]`), so no key and no `id` starts with `$` and nothing is escaped. Named parts keep the
    members section 7 defines, and an app's own members of a part are nodes. A new part, `data`, holds JSON the
    protocol does not read into nodes, with its `title` and `description`. `talk`, `card` and `image` take a `title`
    and a `description` like every other node. Runners-up, not taken: bare values with their titles held by their
    group, which spread a value's words apart from it; a group named `object` and a list `array`, after JSON Schema,
    which name the encoding; a row's `id` among its members as a value; two kinds of path, one for names and one
    for differences. Path length, weighed once it was built: every action of the examples has as many steps as
    before, `$` in front of a part's own member being the only addition, and a value's change in a difference takes
    one step more (`$value`); both stay. Runner-up, not taken: a sidebar that passes paths through to what it holds.

43. **Fields in one order** (8 December 2026). A writer writes a node's fields in the order of spec 4.1, whatever
    order an app gave them in: `title`, `description`, then a value's `format`. A named part's members follow its
    table in section 7, each table now putting `id`, `title` and `description` first, and then the app's own in the
    app's order; a link is `title`, `description`, `to`. Found when the library was read against the spec: the writer
    kept the app's order, and section 7's tables had none. Runner-up, not taken: no order for words, which would
    have left two trees that say the same with different versions.

44. **A shape says what is known ahead, and may grow** (8 December 2026, spec 6.9). A shape is made from what the
    server can see before any seat reads, which in the library is one run of the scene on an example: an action that
    comes later, a talk's `say` once the talk opens, or a row's action in a list that was empty then, is not in it.
    Inside a named part or a row a tree may hold what its shape does not show, a server may add it to the shape, and
    a reader takes such an action by its path. Found when the library was read against the spec, which promised every
    action the scene could ever offer. Runner-up, not taken: an app declaring such actions ahead, which asks every app
    for what most never need.

45. **No server-rendering experiment** (8 December 2026). The React experiment in Next.js, a server component reading
    a scene and a client going on from the same tree, is not done, and leaves the roadmap. The fetch adapter
    (`@viliai/libretto/fetch`) stays, for serving an app from such a framework.

46. **Scenes that stay alive: the direction, one step at a time** (8 December 2026). The library, not the protocol,
    may come to keep a scene alive for a seat at an address, with a start and an end, so that work that goes on while
    a scene is open (a stream, a model writing a reply) can be written cleanly. It is taken on in this order, each
    step decided when the one before has shown what is left: (1) an action that moves the seat, which spec 6.2 has
    and the library lacked; (2) the mail example rewritten on it, its folder and thread in the address; (3) a kept
    scene, small, only if step 2 leaves a need for one; (4) the session as a piece Vili can take, when Vili is ready.
    Parts, `changed` for one part and a reactive core wait for a measurement or a real app. Runner-up, not taken:
    leaving memory the app's own business, as module variables with `changed`.

47. **No kept scene** (8 December 2026), closing step 3 of decision 46. Steps 1 and 2 are done: an action moves the
    seat with `go`, and mail keeps its folder and thread in the address. After them no case was found where a person
    using an app gains from memory kept for one seat: what they see fits the address or the app's shared data. The
    cases that need it (a database transaction per seat, a stream followed while read) are a developer's. What
    could reach people is knowing when a seat opens a scene and when it leaves (who is here, a hold released, a
    player who left), with no memory kept; it is weighed with the live game on the roadmap. Step 4 stays as decision
    46 says. Runner-up, not taken: a SQL console with a transaction per seat as the case for a kept scene.

48. **A card is an approval** (8 December 2026). The part `card` is named `approval` and a talk's `cards` is
    `approvals` (spec 3, 7.1, 7.2), so that Libretto and Vili have one word for one thing: Vili's own specification
    already says an approval, a talk's `approvals`. The library follows: the builder is `approval`, a path step is
    `$approvals`, and the presenters name the part by its new word. The old words are gone, with no alias and no
    reader of them: `card` is now a name no part has. Decisions 16, 23 and 42, A10, A14 and B15 keep the old word as
    they were written.

49. **A talk is a conversation** (12 December 2026). The part `talk` is named `conversation` (spec 3.6, 7.1), so
    that one thing has one word: Vili's own specification (`scenes.73`) already names it a conversation, and Vili
    could not write that name while this spec kept it for no part, since a name it does not define must hold a dot.
    Decided as decision 48 was for `approval`. The library follows: the builder is `conversation`, a tree says
    `{"$": "conversation", …}`, the paths `$say`, `$approvals` and `$lines` are as they were, the HTML binding's query
    parameter is `conversation`, and the presenters name the part by its new word. The CLI's command stays `:t`. The
    old word is gone, with no alias and no reader of it: `talk` is now a name no part has. The decisions above and the
    lists below keep the old word as they were written.

50. **A conversation's entries are messages** (12 December 2026). A conversation's `lines` is named `messages`
    (spec 2, 3.8, 5.4, 7.1), and a path step `$lines` is `$messages`, so that one thing has one word across Vili's
    specification, Vili's code and this format; "line" is kept for a line of text alone. "Line" also meant a line of
    text and was defined nowhere, and what it added beside "message", that an entry may still be being written, or
    may have failed or been cut, its `status` already says. A message keeps its members and statuses. The argument
    of `say` that holds the words, `line`, is named `text`, the member of a message those words become: with
    `multiline` it holds paragraphs, so it was no line of text either. Decided as decisions 48 and 49 were. The
    library follows: the builder `conversation` takes `messages`, the presenters mark them `data-kind="message"`
    in a list `data-kind="messages"`, and the examples' ids are `m1`, `m2`. The old names are gone, with no alias
    and no reader of them. Spec 2 defines the word, and says that a binding of messages means by it what it
    carries, never an entry. Decisions 15, 23, 31 and 49 keep the old word as they were written.

## 2. Adopted on the author's instruction

Each was a choice of the draft's writer, adopted under decision 11. Any of them can be reopened.

**The encoding and the model**

- **A1. The `$` key and its escape** (spec 4.1, 4.2). An action and a named part are marked by a member `$`, written first. A key of data that starts with `$` takes one more `$`. *Replaced by decision 42: no key starts with `$`, and nothing is escaped.*
- **A9. A name defined elsewhere holds a `.`** (spec 3.5), so this document's own names can grow without meeting an app's.
- **A12. Keys** (spec 3.2). A name may use the letters and digits of any script. A key of data may be any string, with advice against one that reads as a whole number. A binding whose names are narrower (a tool's name of plain letters) says how it writes a key.
- **A13. `off` or absent** (spec 3.4). An action that does not apply at all is left out; one that applies but not now has `off`.
- **A16. A list of rows is the server's choice, except where it holds an action** (spec 3.3, 5.3). The `id` rules bind a list that holds an action, and any list the server names by `id` in a difference; elsewhere `id` is data. A writer may always compare by position and send a list or a string whole, so a view that changes at a high rate pays for nothing new.
- **A19. A reader keeps what it does not know** (spec 3.4), so a change that names an unknown field of an action still fits.
- **A20. A key that reads as a whole number has no place to keep** (spec 3.2, 4.3). A reader need not keep where such a key came, and an app gives its place no meaning. A reader that holds a group as its language's plain map then conforms, which the first adopter needs: it reads a game's world at every tick as plain values and cannot pay to wrap each one. No name is such a key, so every key that leads to an action keeps its place.
- **A21. A step is never escaped** (spec 3.6). It is the key or the `id` itself; in JSON the step `$ref` names the member written `$$ref`. *Replaced by decision 42: no key starts with `$`, and nothing is escaped.*
- **B8. Data stays inline** (spec 3.2, 3.7). No part wraps a value the app handed over whole. What tells a face such a value from a group it should draw as a section is the state's schema (B1). *Replaced by decision 41.*

**Differences**

- **A2. A change says its kind** (spec 5.2): exactly one of `set`, `remove`, `insert`, `append`, `move`. The format this starts from says a removal by leaving the value out, so a change turns from "set" into "remove" whenever its value is lost on the way. `insert` adds items to a list and `append` adds text to a string.
- **A3. `before`** (spec 5.2). One member places what is added or moved.
- **A4. A number as a step** (spec 3.6), for a list whose items have no `id`.
- **A5. A path may end in a field of an action** (spec 3.6, 5.2).
- **A18. A position in `before` counts the list before the change** (spec 5.2), `before` never names the moved node, and several inserted nodes go in, in order, in front of it.

**Requests**

- **A6. `busy` and `settled`** (spec 6.1, 6.4). One sign on an answer says more is coming, and one member on a read waits for it to end. Busy means work under way now, never a wait for a time or for a seat, and its absence promises nothing. The alternative, a read not answered for changes that only add text, was set aside: a seat that acted wants the outcome in one wait.
- **A7. What an act answers** (spec 6.2): `taken`, `version`, and where they apply `value`, `moved`, `since` with `changes`, and `busy`.
- **A8. The codes of a refusal** (spec 6.3): `off`, `invalid`, `gone`, `stale`, `forbidden`. A server may give others.
- **A15. A read can be sent elsewhere** (spec 6.1): `moved`.
- **B3. A check is part of version 0** (spec 6.5). An act's members with nothing done, answered `ok` or with the refusal the act would get. Every server answers one, at least with what it can know without doing the action. The answer may carry the action's `input` as it would be with those arguments, for a choice that depends on another.
- **B7. What `at` refuses is the server's judgment** (spec 6.2). The protocol gives the code, `stale`, and does not say which changes count.

**Actions**

- **B5. An action says what it returns and what it does** (spec 3.4): `output`, a schema for its value, and `effect`, `read` or `destroy`. A link already covers opening another scene, so `read` is for an action that answers something and changes nothing.
- **B9. Arguments a face can draw** (spec 3.4). The list follows the forms the Model Context Protocol lets a server ask a person to fill, read in its draft on 4 December 2026: flat properties that are a string (with `minLength`, `maxLength` and the formats `date`, `date-time`, `email`, `uri`), a number or an integer, a boolean, one choice (`enum`, or `oneOf` of `const` and `title`) or several (`items` with `enum` or `anyOf`). An argument outside the list is allowed here.

**The named parts**

- **A10. What a talk holds** (spec 7.1). `lines`, `open`, `say`, `cards`, `error`; a line has `id`, `text`, `status`, `speaker`, `reason`, `own`, `only`, and `ai` by decision 15. Left as the app's own members: how many lines are unread, whether the talk is quiet, and whether a seat's next line would be private.
- **A11. A talk does not fix the order of its lines** (spec 7.1). The list's order is the order to read them in, and the server chooses it.
- **A14. A card is small** (spec 7.2): `id`, `summary` and its answers.
- **A17. A writing line's text may be set whole** (spec 7.1), and is fixed once the line's status is no longer `writing`.
- **B12. A talk promises nothing about how long a line stays** (spec 7.1). A server takes one out with `remove`. Vili keeps a line that failed or was cut, and takes a line away in two cases.

**Words**

- **B1. A part's words, in direction** (spec 3.7). A key is the part's name and, where nothing else is said, its words. Words, a format and a translation for state go in a JSON Schema of the scene's state, the way an action's arguments have theirs in `input`, and never beside each value. How a reader is given that schema is left for later (list 3). *Replaced by decision 41.*

**What is not the protocol's**

- **B15.** How a seat proves who it is, who pays for a model in a seat, and which actions a seat is given, a card's answers among them. A server decides what each seat's tree holds (spec 1).

**From building the library**

The reference library was built from the spec's text alone, and its findings (`git show 6496db3:findings.md`) list where the text was not enough. Each finding is answered in the spec, nearly always with what the library had done meanwhile. The numbers are the findings' own.

- **1.1** A key that reads as a whole number is never moved, never named in `before`, and added with no `before` (spec 5.2). Two trees are the same but for the place of such keys (spec 9).
- **1.2** What a node in a change is depends on what its path names then, so a reader with nodes of its own reads each change as it applies it (spec 5.2).
- **1.3** A change that is not what section 5.2 describes does not fit, an unknown kind included, so a later version's new kind costs an older reader one whole read (spec 5.3).
- **1.4** With `settled` a server answers as soon as the scene is not busy, whether or not anything changed (spec 6.1).
- **1.5** An act's `version` is absent where the seat can no longer read the scene. An act at an address that has moved is refused as `gone` and may say where (spec 6.2).
- **1.6** `issues` is an object from a top-level argument's name to one sentence (spec 6.3).
- **1.7** A returned `value` is written with the escape. Arguments and schemas are plain JSON (spec 6.2). *Replaced by decision 42: no key starts with `$`, and nothing is escaped.*
- **1.8** A `set` that names a row by `id` carries that `id`. A `set` by position may put anything (spec 5.2).
- **1.9** A field added to an action goes to its place in the written order, an unknown one after (spec 5.2).
- **1.10** One version never names two states, a restart included, so a server that keeps nothing makes it from the state or from a lasting revision (spec 5.1).
- **1.11** A reader accepts `$` anywhere. A writer puts it in front of every member whose place it keeps (spec 4.1).
- **2.1 to 2.13 and the small ones**, each as the library did it: the top is a group with no name; a number is any finite double; the order of `properties` is the arguments' order; `"type": "object"` is written; the four formats are checked; an action with no `input` takes none; an act by a position is refused; a field takes `set`, `remove` and `append` only; a text that is not well written may be refused; `action` is never a name; "smaller" is the server's estimate; `busy` is `true` or absent; `wait` may be a fraction; addresses are compared as strings; a string step finds the one item with that `id`; `off` is never empty.

Where the library does not yet do what the spec now says: it does not report an empty `off`, and a refusal for a moved address carries no `moved`. Not taken up: an `at` on a check, so a check cannot say `stale`.

**From the first binding**

Adopted on 4 December 2026 under decision 11, when the author left to the writer what the writer was confident of.

- **B4. A read of one part** (spec 6.6). A read gives `part`, a path, and `last`, a count. What is answered is still a tree, with parts left out: the groups on the way down hold only the key that leads on, and a long list of rows holds only its last rows. The answer says beside the tree what was shortened (`cut`). A difference is between two such trees, so no change names a row the reader was not sent, and the library applies one as it applies any. The member is `part` and not `path`, since an act's `path` is the action's name. Left out: the rows in front of the last ones, a list that is not a list of rows, and one long string. Not measured: what making a view costs on a large tree.
- **The binding for HTTP** ([bindings/http.md](bindings/http.md)), for readers that know Libretto: the address is the resource; a read is a `GET`, an act a `POST`, a check a `POST` with a header; what the protocol says beside the address travels in headers, so the app's own query is untouched; `at` is `Libretto-At` and the version the entity tag (`at` was first sent as `If-Match`; see the review of earlier work, below); the key on an act is `Idempotency-Key`; `moved` is a body and not a redirect, so the reader learns it; the live stream is an event stream whose events are ordinary read answers and whose ids are versions. A program on the same computer uses the same binding over a Unix domain socket.
- **The key on an act** (spec 6.2): an optional `key`, made by the seat. A server that keeps keys answers an act sent again with its first answer and does not do it twice; one that keeps none does it each time.
- **The terminal face** (4 December 2026): any app, from the tree alone, over HTTP or a Unix domain socket. Its ways are Vili's terminal's, which were worked out with people, written again for any tree, since Vili's printer works on Vili's own model of a scene: a page printed whole when it opens and after that only what changed; a command is an action's path with its rows left out, a row named by its number or its `id`; named arguments, a bare value for the one argument; what is off listed with why; a talk opened alone, where a line with no `/` is said; an action that cannot be undone asked about first. Its own commands start with `:`, where Vili's start with `/vili.`, so that they never meet an app's.
- **The browser face** (4 December 2026): any app, drawn from the tree alone, with no framework and no build, given by the HTTP server at the scene's own address to a browser that asks for a page. Plain values as pairs, plain rows as a table, an action as a button or a form drawn from its `input` and checked as it is typed, a talk as a conversation with its line growing as it is written. The keys are its only words, shown as a person writes them (`due_date` as "Due date").
- **The binding for WebMCP** ([bindings/webmcp.md](bindings/webmcp.md)): the page is the agent's place, so a scene's actions are tools of their own and the list follows the scene, beside `read`, `open` and `act`. The tools are made by one rule (`@viliai/libretto/tools`). A tool answers the protocol's answer as a value, a refusal included, so that an agent reads the app's sentence. Of WebMCP's hints, `destroy` is `consequentialHint`, and reading a scene is `untrustedContentHint`, by the writer's reading of the hints' names.
- **Presenters** (the author, 4 December 2026): as in Vili, where a scene's container may have a presenter of the author's over the default one. Here the tree is the container, the face is the default presenter, and an app's presenter is a function given a scene by its address's template, or a named part by its name, that answers an element. It is given only the tree and the ways to act in it, so a person can do nothing through it that the other doors cannot; it may use any framework inside, and hands what it does not draw back to the face.
- **The map and the plain API** (bindings/http.md section 8, the author's approval of 4 December 2026): an app may declare a map, every scene by its address's template with its state's schema and its actions, an action keyed by its path with `[]` where a row is. From it, a plain web API at the same addresses (a `GET` for a scene, a `POST` for each action under it) and an OpenAPI document. A link in the plain form is `{"href", …}`, a URL and not an id, so that a program follows it without knowing the app's templates. One address answers both forms, Libretto's asked for by its media type. A tree is checked against its map, so that the map cannot drift from the app. This is the description of the whole app (B2), entered on the author's word.
- **The Model Context Protocol's tools from the map** (bindings/mcp.md section 6): where an app declares a map, each action of every scene is a tool of its own, its scene's template's values and its rows' `id`s among its arguments. The list is made from the map alone, so it is the same for every caller, as that protocol asks. This takes the place of "pinned scenes", which the map made needless.
- **Routes are optional** (the author, 4 December 2026). An app may declare its routes, and only the plain web API with its OpenAPI document needs them. Without them an app is served to faces, models and Libretto's readers over every binding. This is the first part of the description of the whole app (B2) to enter the plan.
- **The binding for the Model Context Protocol** ([bindings/mcp.md](bindings/mcp.md), whose section 9 has each choice and its reason). That protocol's revision 2026-07-28 has no session and forbids a list of tools that follows a connection. So four fixed tools, `read`, `act`, `destroy` and `check`, are the binding, and a tool for each action is an option for scenes whose address is known ahead, which is not built. This turns round what was agreed before that revision was read, where the fixed tools were the fallback and were "open, read, act".

- **Asking the person while a call runs** (bindings/mcp.md section 7a; asked for by Vili's adoption and approved by the author, 4 December 2026): the binding for the Model Context Protocol gives the app `ask` through its seat, by the option `asking`, where the client can be asked. Under that protocol's revision 2026-07-28 a question is answered `input_required` and the call is run again with the answer, so an action asks before it changes anything; under earlier revisions it is a request sent while the call runs. Libretto's three requests gain nothing: the question is the binding's.

**From the review of earlier work**

On 4 December 2026 the field was read at its sources for what Libretto repeats, misses or gets wrong (`git show d679e0e:prior-art.md`). What it changed so far:

- **What Libretto claims as new.** No one part is: Restful Objects (2012) listed an unusable action with a reason and checked arguments without acting, OData advertises an entity's available actions, LiveView follows a page by differences, and Dialup (2026) reached the scene on its own. The explainer said that earlier work never said why an action is unavailable, and that the generic client hypermedia waited for never came; both were wrong and are corrected. The claim now is the whole: one tree for each scene, read alike by a person's interface, a model and a program, with the reason, the check and the differences reaching every reader.
- **`at` is not `If-Match`** (bindings/http.md section 3; the author left the fix to the writer). HTTP says a server that finds an `If-Match` does not hold MUST NOT perform the method, and `at` leaves that to the server's judgment, so `at` travels as `Libretto-At`. `If-Match` now means what HTTP says: the binding, and the plain API, refuse with `412` where the scene is not at that version. The rest of that review's list was settled on the same day, each by the writer, as follows.
- **Caches** (bindings/http.md section 2). An answer is for one seat, so a whole tree says `Cache-Control: private, no-cache`, and a difference, a held read and another address `no-store`; every answer says `Vary` with the headers that change it. `If-None-Match` is answered `304`, so a client that knows only HTTP can ask whether it holds the scene. The plain form's entity tag is its own, `"plain:<version>"`, since two representations get two strong tags; `If-Match` takes either. RFC 3229's differences of bytes were considered and not adopted.
- **The stream in a browser** (section 4). A reader that knows Libretto reads it with `fetch`. `EventSource` follows a scene whole and resumes by `Last-Event-ID`, and is given no query fallback, since the query is the app's. The stream says `Incremental: ?1`.
- **`Idempotency-Key`** (section 3, spec 6.2). Written as a quoted string, a bare one still taken; an act sent again while the first is under way is answered with the first's answer once there is one, which is what the library did already, and not refused with `409` as the draft allows: the spec's rule is "the answer it gave". How long keys are kept is said in a server's documentation.
- **The map is for everyone** (section 8.1). It, the OpenAPI document and the tools made from it show every reader what could exist; an app keeps out of it what is not for all to know, and a server refuses on act whatever any description showed.
- **A version can recur** (spec 5.1). A state that comes back may have its old version, so an act chosen on the first of two equal states is taken as chosen on the second. Said, not changed: a server that must tell them apart makes versions that do not recur.
- **A reader of one part keeps its place** (library). The rule was in spec 6.6 already; the simple server now keeps the tree at a held read's `since` for as long as it holds it, so changes elsewhere cannot push it out and answer the part whole.
- **Holding and backing off** (section 2). The server's longest time wins; a server may answer a little early at random; a reader backs off when a held read comes back at once unchanged, and a server under load answers `429` with `Retry-After`. Both faces of the library now wait a second before reading again after such an answer, where before they read in a tight loop against a server that holds no read. `Preference-Applied` says which preferences a held read honoured.
- **The end of permission in a stream** (section 4). A `refused` event with `forbidden`, and the stream ends. The server now reads before it answers a stream, so a scene that cannot be read is answered with its refusal's status, and a reader coming back to a moved scene `204`: either stops a browser's reconnecting, which before would have gone on for ever.
- **`busy` ending** (spec 6.4). It does not move the version; only `settled` or a stream reports it, and a seat, a model above all, does not take what a busy scene does not show yet as absent.
- **Three small rules** (spec 5.3, 6.1, 6.2). A change of a kind the reader does not know was already a change that does not fit (5.3). A seat applies an act's `changes` only where their `since` is the version it holds, as the library's reader already did. A seat following several scenes is promised no consistency across them.
- **Standard pieces.** `Preference-Applied` is used. `settled` is to be registered once the protocol has a name. `428` and `QUERY` are left until an app needs them (section 9).
- **A reader that moved on while a read was under way reads again from where it is** (`Reader`, 5 December 2026). A face holds a read while the person acts; the act brings the reader to a newer version, and the held read then comes back with changes from the older one. The reader used to drop them and read the scene whole after every act; it now reads again from the version it holds.
- **The face as a page in the conversation** (bindings/mcp.md section 7c; agreed by the author on 5 December 2026). A server may offer the face as an MCP App: the tool `show` draws a scene for the person in a host's frame, and what they do there goes through the same tools the model calls. The face now sends its forms and asks before an action that cannot be undone in ways a sandboxed frame allows, in every page. Tried with a small host written here, not in a chat host. Taken out with the old library on 5 December 2026, and built again on 8 December 2026 on the web presenter: the binding's option `page`, the page's script `mountMcpApp`, the page following the scene with held reads; forms are again sent on their button and on Enter. Asking before an action that cannot be undone is left to the host, through the tool `destroy`. Tried in MCP Inspector 2.18.0 and in a stand-in host on the showcase, not in a chat host.
- **No verbs but `POST` for actions in the plain API** (bindings/http.md section 8.3; decided 5 December 2026). A `GET` for an action whose `effect` is `read`, or a verb named in the map, was weighed and turned down: arguments that nest do not fit a query, it would be a second way to do one thing, and a read is already a scene's `GET`.
- **The seven views that contradict a choice** (prior-art.md section 6, answered 5 December 2026). None changed a choice. The check stays, and an app that wants a draft kept on the server shows it as state (spec 6.5). One address with two forms stays, its stable promise being the map (bindings/http.md section 8.4). No marker hides a part from one kind of reader. The tree stops at state, actions and reasons, and tools made from each action stay optional. Availability stays in the answer to a read. The generic face is for people who use an app often, not for public screens. Whether carrying actions that are off pays for its size is the benchmark's to measure.
- **Conformance cases for `move`**, written with the author's yes: a row moved and changed in one difference, a move in front of a key that then moves, a move in front of an `id` that is not there, and a row put in front of a long list, which sends none of the rest (`test/apply.test.ts`, `test/difference.test.ts`). Each held already; they keep `move` exercised.

**From Vili's adoption**

- **The terminal face reaches a server over the Model Context Protocol** (bindings/mcp.md section 7b; proposed by Vili's session and agreed by the author, 4 December 2026). Vili is taking out its own terminal for a person, and reaches its apps through a server of that protocol built on this library. The library gained the reader's half of that binding (`@viliai/libretto/mcp-reader`), and the terminal face starts such a server as a program and is a person's terminal on it, asking in the terminal what the server asks of the person. Tried against Vili by its session: its notice was asked as a yes or no, and the page printed after it.

- **Vili's engine answers the three requests itself** (its session's report, 4 December 2026): read, act and check, with an address being a scene's route and its query. The library's conformance suite, run with the engine as its server on a small app, found nothing. That says nothing was found on what the suite reaches, not that the engine conforms (see the suite's own note).

What the first adopter met while taking the library, each as it reported it.

- **The library's differences measured against Vili's own walk** (4 December 2026, the library at its first delivered commit). On a real-time game's view at every tick (300 ticks in each of four windows, views of 25,000 to 56,000 bytes, the median of 30 passes, Node 26.12 on one laptop): every difference applied with `apply` gave the next view's JSON text exactly; the differences were 9 to 29 % smaller than Vili's; making one took about 1.5 times as long (115 to 299 microseconds against 85 to 168) and applying one 1.5 to 2 times as long (14 to 45 microseconds against 9 to 24). Comparing rows by `id` cost 10 to 20 % more to make than comparing by position and gave the same size. Not measured: QuickJS, a browser, a guest's device, and where the extra time goes. The adopter's own reading is that nothing here rules the library out for the tick path. Nothing in the library or the spec changed for it.

## 3. Left for a later version

Each is out of version 0 on purpose. What would settle it is said.

- **B2. A description of the whole app.** Entered as the map (list 2, From the first binding); what follows is how it was left. The tree says what is so now, and cannot say what could ever be there: an empty list shows none of its rows' actions, and a scene that is not open is unknown. A fixed list of tools and a generated API document both need that. It is to be designed once the bindings for the Model Context Protocol and HTTP have been tried in the reference library and show what they need of it. The author wants more discussion before it enters any plan.
- **B1, the rest. How a reader is given a scene's schema:** with a read that asks for it, in the description of the whole app, or both. To be settled when the reference library draws its first scene for a person from the tree alone. *Closed by decision 42 (8 December 2026): a node carries its own words in every read, so a reader needs no schema to draw a scene, and one that wants a scene's shape has the map.*
- **B6. The floor in a talk.** Whose turn it is and who is next, as state inside the talk. A talk may carry it as members of its own today. To be given a form when a model's seat is designed in Vili, since that seat is what reads it. *Closed by decision 23: a talk carries it as members of its own; reopened if Vili's model seat needs a form for it.*
- **B13. An answer of nothing.** A seat saying it has read a version and does nothing, for a server that steps only when its seats have answered. To be defined when Vili settles how a world runs under a test's clock. *Closed by decision 23: not the protocol's for now; reopened if Vili's clock for tests needs it.*
- **B14. Who is here.** What a tree says of the seat itself and of the others. An app shows it as its own state for now. Agreed in direction with the author on 4 December 2026: who is here is to be shown as a named part, a list of the people in a scene, with no new request; and noticing that someone has gone is the server's and its transport's, never the protocol's, since how long unheard counts as away differs from app to app and a model's seat holds no connection between its turns. Set aside: a lease in the protocol, by which a reader says it is here and the server times it out. The part's shape is to come with the floor in a talk (B6) from Vili's shared topics, when they take the library. *Closed by decision 23 and confirmed on 8 December 2026: who is here is the app's own list, which every face and model reads by its title now that every node has one (decision 42); it has no rules a list of rows cannot say, so it is no named part.*
- **Sessions.** The protocol has none, by decision 8, and gets none. Whatever a server keeps for one reader is a cache or a lease, and losing it costs at most one whole read. What a session is wanted for is met elsewhere: who the reader is, by the seat; state that lasts, by the app, kept for a seat or at an address; a live stream, by a binding, as a read that does not end; who is here, as above. The key on an act is in the spec since 4 December 2026 (list 2, From the first binding).
  - **What Vili holds that is more than a cache** (its report of 4 December 2026, read in its code and not run; its shared topics and its game worlds were not read). For a client with no page of its own (a terminal, a simulated person, a test) its engine keeps one memory in which the open scene's own code stays alive. It holds a form's draft, whatever state that code made for itself, and the scenes behind the open one. None of it can be rebuilt from the seat, the address and a version, and when it is lost the scene opens afresh and a press that met the loss is not done. The spec already gives two of the three to the reader: a draft is the face's (6.5), and the way back is the reader's (decision 8). The third is the open one: a scene whose tree depends on memory kept for one client. Over a binding with no session, a request has to reach that memory by something it says, so the memory is kept for a seat at an address and never for a connection; a tree that came back afresh is then only another version, and a press chosen on the lost one is what `stale` refuses (6.2). Not decided, and Vili's to propose for its own engine.
