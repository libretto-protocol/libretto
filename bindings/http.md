# Libretto over HTTP

Working draft. 4 December 2026. For [spec.md](../spec.md), working draft, version 0.

This document says how the three requests of spec section 6 travel over HTTP, for a reader that knows Libretto: a face on another computer, a model's host reaching a server over the network, a program written against the protocol. It is the first of two forms over HTTP. The second, a plain web API with an OpenAPI document for a program that knows nothing of Libretto, is made from a map that an app declares (section 8).

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as RFC 2119 defines them.

The reference library has this binding as its entry `@viliai/libretto/http`, which knows no transport except under Node, where the same entry also gives `handler`, a request handler for Node's own server, which listens on a port or a Unix domain socket.

## 1. A scene is a resource

A scene's address is the path and query of a URL under the server's base. The scene at `/orders/42` is read at `https://shop.example/orders/42`, and the address keeps its own query: `/orders?status=open` is read at `https://shop.example/orders?status=open`.

What the protocol says beside the address travels in headers, so that no query parameter of the binding's can meet one of the app's.

| | |
| --- | --- |
| A read | `GET` of the address |
| An act | `POST` to the address |
| A check | `POST` to the address, with `Libretto-Request: check` |

`HEAD` is a read with no body. Any other method is answered `405`, with `Allow: GET, HEAD, POST`.

Every answer's body is the answer of spec section 6, as JSON, with nothing added but what section 5 says of a refusal.

## 2. A read

| The read's member | Travels as |
| --- | --- |
| `since` | `Libretto-Since: <version>` |
| `wait` | `Prefer: wait=<seconds>` (RFC 7240) |
| `settled` | `Prefer: settled` |
| `part` | `Libretto-Part: <a path as JSON>`, for example `["desk","lines"]` |
| `last` | `Libretto-Last: <count>` |

Both preferences may be given together: `Prefer: settled, wait=20`. A server holds a read for at most its own longest time, and `settled` with no `wait` is held for that long.

The answer is `200` with the whole tree, a difference or another address in its body. Where it names a version, the version is also its entity tag: `ETag: "<version>"`.

**What a cache may do with it.** A scene is what one seat is shown, so an answer is never for a shared cache, and a difference's body is not the representation its tag names. So:

- An answer with the whole tree, to a read that was not held, says `Cache-Control: private, no-cache`: a cache that keeps it for its seat asks again before it uses it.
- A difference, a held read's answer (one that gave `wait` or `settled`) and another address say `Cache-Control: no-store`.
- Every answer says `Vary: Accept, Libretto-Since, Libretto-Part, Libretto-Last, Prefer`.
- A read without `Libretto-Since` that says `If-None-Match` with the tag of the scene's version now is answered `304`, with no body, as HTTP says (RFC 9110, 13.1.2). So a client or a cache that knows only HTTP can ask whether what it holds is still the scene. A reader that knows Libretto gives `Libretto-Since` instead, and is told what changed.

RFC 3229 (`A-IM`, `226 IM Used`) was considered for differences and not adopted: its differences are of bytes, and a cache between the two ends would have to know them.

A held read's answer says which preferences were honoured, as RFC 7240 asks: `Preference-Applied: settled, wait=20`, `wait` as the longest the server would hold it.

**How long to hold, and backing off.** A server's own longest time wins over the `wait` a reader asks. A server MAY answer a held read sooner than its time, by a small random amount, so that readers that started together do not all come back together. A reader whose held read is answered at once with nothing changed, as by a server that holds no read, SHOULD wait before it reads again, a second or more, and SHOULD NOT read in a tight loop. A server that is too busy to hold a read answers `429 Too Many Requests` with `Retry-After`, and the reader waits that long.

`moved` is answered `200` with `{"moved": "<address>"}` and not with a redirect. A client that follows redirects by itself would go there without the reader learning that its address changed, and the reader keeps the address (spec 6.1).

## 3. An act and a check

The body is a JSON object:

```json
{ "path": ["items", "b7", "remove"], "input": { } }
```

`input` is left out where the action takes no arguments. The rest of an act's members travel in headers:

| The act's member | Travels as |
| --- | --- |
| `at` | `Libretto-At: <version>` |
| `key` | `Idempotency-Key: "<key>"` |
| `part`, `last` | `Libretto-Part`, `Libretto-Last`, as on a read, and only with `Libretto-At` |

An act that was taken is answered `200`, with its version as the entity tag where it has one. A check that finds nothing is answered `200` with `{"ok": true}`.

**`at` is not `If-Match`.** What `at` refuses is the server's judgment (spec 6.2): a scene may have changed since the seat read it and the action still be the one the seat meant, as when a reply is being written while a person presses a button. HTTP gives `If-Match` no such room: a server that finds the tag does not match MUST NOT perform the method (RFC 9110, 13.1.1). So `at` has a header of its own, and a refusal for it is `412`, as for any precondition a request states.

`If-Match` keeps the meaning HTTP gives it. A request that says it is refused with `412` and the code `stale` unless the scene, as this seat reads it, is at that version now (`*` holds for any scene that is there). This is for a program that wants the strict rule, the plain API's callers among them (section 8). A server built on the three requests reads the scene and then acts, as two steps, so a change between the two is not caught by `If-Match` alone; a server with a lock of its own can do better. An earlier draft of this binding sent `at` as `If-Match`, and was wrong to.

A server that keeps keys (spec 6.2) answers an act sent again with the same `Idempotency-Key` with the answer it gave, and does nothing more. The key is a Structured Field String (RFC 9651), written in double quotes, as the header's own draft asks; a server takes a key written bare as it is. An act that is sent again while the first is still being done is answered once the first is, with its answer. A key kept for another act of the seat is refused with `invalid`, which is `422`, as the draft says. Libretto never requires a key, so the draft's `400` for a missing one does not arise. How long a server keeps keys is its own, and it says so in its documentation, as the draft asks.

## 4. The live stream

A reader that follows a scene asks for it as a stream: a `GET` of the address with `Accept: text/event-stream`. The headers of section 2 apply, but for `wait` and `settled`.

A reader that knows Libretto reads the stream with a client that can send headers, such as `fetch` in a browser. A browser's own `EventSource` sends none but `Last-Event-ID`, and the binding gives its headers no place in the query, which is the app's (section 1). So `EventSource` follows a scene whole and takes it up again where it left off, and cannot ask for a `part`, `last` or a `since` of its own on its first connection.

The answer says `Cache-Control: no-store` and `Incremental: ?1`, so that a proxy passes each event on as it comes and does not hold the stream back.

Each event is one read's answer, the event's `data` its JSON and its `id` the version it brings the reader to. The first event is the whole tree, or a difference where the request gave `Libretto-Since`; each one after is a difference. A reader applies them as it applies any answer (spec 5.3), and where one does not fit, it reads whole and starts a new stream.

A reader that comes back after the connection broke sends the last `id` it had as `Last-Event-ID`, as the event stream's own rules say, and the server goes on from that version, or answers whole where it no longer knows it.

An event named `moved` or `refused` carries that answer, and the stream ends after it. A seat that may no longer read the scene, as when its permission ended while the stream was open, is told so by a `refused` event, its `code` `forbidden`. While nothing changes, a server sends a comment from time to time, so that a connection that went quiet is not taken for one that broke.

A stream ends, and an event-stream client then connects again. So a server reads the scene before it answers the stream: a scene that this seat cannot read is answered with its refusal's status (section 5), and a reader coming back with `Last-Event-ID` to a scene that has moved is answered `204`. Either ends the client's reconnecting. A reader that first asks for a scene that has moved is told where, as the stream's first event.

An event is sent where something changed and also where `busy` changed, so a reader that follows a stream knows when the work it waits for has ended. A plain held read does not: `busy` is not part of the tree, so its ending does not move the version (spec 6.4), and only `settled` or a stream reports it.

## 5. A refusal

A refusal is a problem document (RFC 9457): `Content-Type: application/problem+json`, its body the refusal of spec 6.3 with the problem document's `status` and `detail` beside it. `detail` is the refusal's `sentence`.

| Code | Status |
| --- | --- |
| `off` | `409 Conflict` |
| `invalid` | `422 Unprocessable Content` |
| `gone` | `404 Not Found` |
| `stale` | `412 Precondition Failed` (what `Libretto-At` or `If-Match` named no longer holds) |
| `forbidden` | `403 Forbidden` |
| any other | `422 Unprocessable Content` |

A request that proves no seat the server knows is answered `401`, and a body that is too large `413`.

## 6. Who the seat is

A server decides a request's seat from its credentials: a token in `Authorization`, a cookie, a client's certificate. Over a Unix domain socket, who may open the socket file is already decided by its permissions. How a credential is issued is the app's (spec 1). A server MUST NOT take a seat from a header the caller merely writes, such as a name.

## 7. On the same computer

A program on the same computer reaches the server over a Unix domain socket in place of a port: the same requests, the same answers, any HTTP client that can be pointed at a socket (`curl --unix-socket`). Nothing is open to the network, no port can be taken by another program, and the socket file's permissions say who may connect. On Windows the same is a named pipe, which Node opens by the same call.

A socket's path holds at most about a hundred bytes on Linux, so a socket is best put in a short directory.

## 8. The plain web API, from an app's map

An app MAY declare a **map**: every scene it can show, by its address's template, with what each holds and offers. Declaring one is optional, and it is needed only here. From it, a server offers each scene as a plain resource that needs no knowledge of Libretto, and an OpenAPI document that describes them all. The reference library has the map as `@viliai/libretto/map` and the plain API as `@viliai/libretto/plain`.

### 8.1 The map

```json
{
  "title": "A small shop",
  "scenes": {
    "/orders/{number}": {
      "title": "An order",
      "params": { "number": { "type": "integer" } },
      "state": { "type": "object", "properties": { "order": { … }, "items": { … } } },
      "actions": {
        "add": { "title": "Add an item", "input": { … }, "output": { … } },
        "items[].remove": { "description": "Takes this item out of the order." },
        "pay": { "description": "Pays for the order.", "effect": "destroy" }
      }
    }
  }
}
```

- A scene is keyed by its address's template, each `{name}` one step of the path, with a schema for each in `params`, and its query in `query`.
- `state` is a JSON Schema of the scene's state in its plain form (8.2).
- An action is keyed by its path, the keys joined by `.`, with `[]` after a list's key where a row's `id` is: `items[].remove`. It says what an action of the tree says of itself (spec 3.4) but `off`, which only the tree can say, now.
- **The map is for everyone.** It, the OpenAPI document made from it (8.5) and tools made from it (bindings/mcp.md section 6) describe what could exist, and every reader is shown all of it, whatever that reader's seat may see or do. So an app keeps out of its map what is not for all to know, and it never stands in for a refusal: a server refuses an act its seat may not do, whatever any description showed.
- The map says what a scene can ever hold and offer; the tree, what it holds and offers now. A tree that holds an action the map does not declare, or declares with another `input`, `output` or `effect`, does not fit its map. The library checks this (`fitsMap`), and its simple server holds every tree to the map while an app is built, so that a map cannot drift from its app.

### 8.2 The plain form

A scene's state, as a program that knows nothing of Libretto reads it: the tree with every action left out, every `$` mark left out, a key that was escaped (spec 4.2) given back as it is, and a link's `to` written `href`:

```json
{ "order": { "number": 42, "status": "open" }, "customer": { "href": "/customers/7", "name": "A. Reader" } }
```

A link keeps where it leads, as a URL, and not only an id: a program follows it without knowing the app's templates, and it may lead anywhere, a search or another app.

### 8.3 The requests

| Request | Is |
| --- | --- |
| `GET /orders/42` | A read: `200` with the plain form. Its entity tag is the version's, of its own form: `"plain:<version>"`, since the two forms at one address are two representations, which HTTP gives tags of their own (RFC 9110, 8.8.3). It is kept as section 2 says of a whole tree, and `If-None-Match` is answered `304` likewise. Another address is `303` with `Location`. |
| `POST /orders/42/add` | An act of `add`: its arguments are the body, a JSON object. `200` with what it gave, `204` where it gave nothing, `201` with `Location` where it took the caller elsewhere. |
| `POST /orders/42/items/b7/remove` | An act in a row: the row's `id` is one step of the path, where its key has `[]`. |

Every action is a `POST`, whatever its `effect`. A read is a scene: a search is the `GET` of an address with its query, `/books?q=tea`, and not an action. So an action whose `effect` is `read` is rare, and where an app has one it is a sign that it should have been a scene. A `DELETE` for an action whose `effect` is `destroy` would say what HTTP does not mean by it, since such an action seldom deletes the resource at its URL. The OpenAPI document says each action's `effect` as `x-effect` (8.5).

A refusal is a problem document with the statuses of section 5. A path that is no scene and no action is `404`. An act that says `If-Match` with the entity tag a `GET` gave, in either form, is done only where the scene is still at that version, and is refused with `412` otherwise (section 3).

### 8.4 Two forms at one address

An address answers both forms. A request that asks for Libretto's own form, `Accept: application/vnd.libretto+json`, is answered as sections 1 to 7 say; every other is answered in the plain form. `application/vnd.libretto+json` is a working name, until the protocol has its own. The library's reader asks for it on every request. Without a map, an address answers Libretto's own form alone, whatever is asked.

An action's URL lies under its scene's address. Where an app has a scene at one action's URL, the `POST` is the action's and the `GET` the scene's.

The plain form is the stable promise, and Libretto's own form is not: a scene may change what it shows from one release to the next, and a program that reads the plain form is held only to the map. So changing the map is changing the API, and an app that has callers versions it as any API is versioned. A server that also offers Libretto's form and a face at the same address answers by `Accept`, and says so to caches (section 2).

### 8.5 The OpenAPI document

The server offers the API's OpenAPI document (3.1) at `/.libretto/openapi.json`, and the reference library also serves Swagger UI for it at `/.libretto/api`: a `GET` for each scene, with its parameters and its state's schema; a `POST` for each action, with its arguments' schema, its value's schema, its refusals by status, and `x-effect` where it has an effect. It is made from the map and from nothing else, so it shows every reader the same (8.1).

## 8a. The face for a browser

A server MAY give a browser that asks for a page (`Accept` holding `text/html`) a face that draws the scene, at the scene's own address, in place of the scene's JSON. The face then reads that same address as a reader does. Nothing else changes: a request that does not ask for HTML is answered as sections 1 to 7 say. The reference library does so on Node, serving the face's own files under `/.libretto/`, which no scene's address may then start with.

A face in a browser that holds a read and reads the same address again asks the browser not to use its cache: a browser holds back a request to a URL while another to that URL waits, and a held read waits by design.

## 9. Not yet

- **A browser on another origin.** A face served from another origin needs the server to answer CORS. Nothing here does yet.
- **A held read that is given up.** A reader that closes a held `GET` or a stream leaves the server's read running until its time is up, since the three functions of a server have no way to call a read off.
- **The Model Context Protocol over HTTP,** which has its own headers on the same transport. Its binding is written, and its transport over a process's input and output; over HTTP it is not.
- **A media type,** once the protocol has a name. Until then every answer is `application/json`.
- **`settled` in the registry of preferences.** RFC 7240 asks that a preference be registered; `settled` is not yet, and is to be once the protocol has a name. `wait` is registered already.
- **`428 Precondition Required`** (RFC 6585), by which a server would insist on `Libretto-At` for an action that must not be taken blind. It needs the tree to say which actions those are, a field the spec does not have, so it waits for an app that needs it.
- **`QUERY`** (RFC 10008), for a read whose `Libretto-Part` outgrows a header. A path is short, and no read has met that limit, so it is not used.

## 10. What was tried

On 4 December 2026, the example shop over a Unix domain socket and over a port on this computer, by hand with `curl`: a request with no seat, a read with its entity tag, an act with the version it was chosen on (then sent as `If-Match`, now as `Libretto-At`) and an `Idempotency-Key` sent twice and done once, a part, a refused act of each kind, a check, another address, a scene that is not there, a method the binding does not take, and a stream that carried a reply word by word to its end. An act with an older `If-Match` was taken, which is right for the example's server, which refuses nothing as stale. Since then the binding, the server's keys, the stream over a socket with its resumption, and the transport over input and output have tests, which passed on 4 December 2026.
