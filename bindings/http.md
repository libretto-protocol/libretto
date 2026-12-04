# Libretto over HTTP

Working draft. 4 December 2026. For [spec.md](../spec.md), working draft, version 0.

This document says how the three requests of spec section 6 travel over HTTP, for a reader that knows Libretto: a face on another computer, a model's host reaching a server over the network, a program written against the protocol. It is the first of two forms over HTTP. The second, a plain web API with an OpenAPI document for a program that knows nothing of Libretto, is made from routes that an app declares, and is not written yet (section 8).

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as RFC 2119 defines them.

The reference library has this binding as its entry `libretto/http`, which knows no transport, and serves it on Node with `libretto/node/http`, over a port or a Unix domain socket.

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

`moved` is answered `200` with `{"moved": "<address>"}` and not with a redirect. A client that follows redirects by itself would go there without the reader learning that its address changed, and the reader keeps the address (spec 6.1).

## 3. An act and a check

The body is a JSON object:

```json
{ "path": ["items", "b7", "remove"], "input": { } }
```

`input` is left out where the action takes no arguments. The rest of an act's members travel in headers:

| The act's member | Travels as |
| --- | --- |
| `at` | `If-Match: "<version>"`, the entity tag the read gave |
| `key` | `Idempotency-Key: <key>` |
| `part`, `last` | `Libretto-Part`, `Libretto-Last`, as on a read, and only with `If-Match` |

An act that was taken is answered `200`, with its version as the entity tag where it has one. A check that finds nothing is answered `200` with `{"ok": true}`.

`If-Match` keeps its own name and not its whole meaning. In HTTP a server refuses a request whose tag does not match. Here the tag is `at`, and a server refuses a mismatch only where what the seat chose on has changed (spec 6.2), with `412`.

A server that keeps keys (spec 6.2) answers an act sent again with the same `Idempotency-Key` with the answer it gave, and does nothing more. How long it keeps them is its own.

## 4. The live stream

A reader that follows a scene asks for it as a stream: a `GET` of the address with `Accept: text/event-stream`. The headers of section 2 apply, but for `wait` and `settled`.

Each event is one read's answer, the event's `data` its JSON and its `id` the version it brings the reader to. The first event is the whole tree, or a difference where the request gave `Libretto-Since`; each one after is a difference. A reader applies them as it applies any answer (spec 5.3), and where one does not fit, it reads whole and starts a new stream.

A reader that comes back after the connection broke sends the last `id` it had as `Last-Event-ID`, as the event stream's own rules say, and the server goes on from that version, or answers whole where it no longer knows it.

An event named `moved` or `refused` carries that answer, and the stream ends after it. While nothing changes, a server sends a comment from time to time, so that a connection that went quiet is not taken for one that broke.

An event is sent where something changed and also where `busy` changed, so a reader that follows a stream knows when the work it waits for has ended.

## 5. A refusal

A refusal is a problem document (RFC 9457): `Content-Type: application/problem+json`, its body the refusal of spec 6.3 with the problem document's `status` and `detail` beside it. `detail` is the refusal's `sentence`.

| Code | Status |
| --- | --- |
| `off` | `409 Conflict` |
| `invalid` | `422 Unprocessable Content` |
| `gone` | `404 Not Found` |
| `stale` | `412 Precondition Failed` |
| `forbidden` | `403 Forbidden` |
| any other | `422 Unprocessable Content` |

A request that proves no seat the server knows is answered `401`, and a body that is too large `413`.

## 6. Who the seat is

A server decides a request's seat from its credentials: a token in `Authorization`, a cookie, a client's certificate. Over a Unix domain socket, who may open the socket file is already decided by its permissions. How a credential is issued is the app's (spec 1). A server MUST NOT take a seat from a header the caller merely writes, such as a name.

## 7. On the same computer

A program on the same computer reaches the server over a Unix domain socket in place of a port: the same requests, the same answers, any HTTP client that can be pointed at a socket (`curl --unix-socket`). Nothing is open to the network, no port can be taken by another program, and the socket file's permissions say who may connect. On Windows the same is a named pipe, which Node opens by the same call.

A socket's path holds at most about a hundred bytes on Linux, so a socket is best put in a short directory.

## 8. The plain web API: not written

Agreed with the author on 4 December 2026, as direction:

- An app MAY declare its routes, each scene's address as a template, and what each scene holds and offers. Declaring them is optional, and is needed only for this form.
- From the declaration, a server offers each scene as a plain resource that needs no knowledge of Libretto (`GET /orders/42` answering the order's state, `POST /orders/42/pay` doing the action), and an OpenAPI document that describes it all.
- Without a declaration, an app is served as sections 1 to 7 say, which is what faces, models and Libretto's own readers need.

How a route is declared, how the two forms share a URL, and how an action's URL is made are to be designed next, starting from what Vili declares.

## 8a. The face for a browser

A server MAY give a browser that asks for a page (`Accept` holding `text/html`) a face that draws the scene, at the scene's own address, in place of the scene's JSON. The face then reads that same address as a reader does. Nothing else changes: a request that does not ask for HTML is answered as sections 1 to 7 say. The reference library does so on Node, serving the face's own files under `/.libretto/`, which no scene's address may then start with.

A face in a browser that holds a read and reads the same address again asks the browser not to use its cache: a browser holds back a request to a URL while another to that URL waits, and a held read waits by design.

## 9. Not yet

- **A browser on another origin.** A face served from another origin needs the server to answer CORS. Nothing here does yet.
- **A held read that is given up.** A reader that closes a held `GET` or a stream leaves the server's read running until its time is up, since the three functions of a server have no way to call a read off.
- **The Model Context Protocol over HTTP,** which has its own headers on the same transport. Its binding is written, and its transport over a process's input and output; over HTTP it is not.
- **A media type,** once the protocol has a name. Until then every answer is `application/json`.

## 10. What was tried

On 4 December 2026, the example shop over a Unix domain socket and over a port on this computer, by hand with `curl`: a request with no seat, a read with its entity tag, an act with `If-Match` and an `Idempotency-Key` sent twice and done once, a part, a refused act of each kind, a check, another address, a scene that is not there, a method the binding does not take, and a stream that carried a reply word by word to its end. An act with an older `If-Match` was taken, which is right for the example's server, which refuses nothing as stale. Since then the binding, the server's keys, the stream over a socket with its resumption, and the transport over input and output have tests, which passed on 4 December 2026.
