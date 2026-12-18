# Libretto as messages

Working draft. 5 December 2026. For [spec.md](../spec.md), working draft, version 0.

This document says how the requests of spec section 6 are written as JSON messages, one request a message and one answer a message, with nothing of any transport's in them. It is the binding a program uses that knows Libretto: it carries every request, a watch's notices included, and rides any transport that carries JSON. Section 5 says how it rides a process's input and output and how it rides HTTP.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as RFC 2119 defines them.

The default binding is messages. Serve it with `app.serve('stdio', {context})` or `app.serve(port, {context})`. Connect with `libretto(url)` or, under Node, `libretto(stdio([command, ...args]))`. The CLI offers a raw message shell with `libretto <target> engage messages`.

## 1. A request

A request is a JSON object with one member that names it, holding that request's members as spec section 6 gives them, and optionally an `id`:

```json
{ "id": 1, "read": { "address": "/increment" } }
{ "id": 2, "act": { "address": "/increment", "path": ["increment"], "input": { "step": 2 }, "at": "v7" } }
{ "id": 3, "check": { "address": "/increment", "path": ["increment"], "input": { "step": 0 } } }
{ "id": 4, "watch": { "address": "/increment" } }
{ "id": 5, "unwatch": { "watch": 4 } }
{ "id": 6, "scenes": {} }
{ "id": 7, "shape": {} }
```

| The naming member | The request |
| --- | --- |
| `read` | A read (spec 6.1), with every member it has: `since`, `wait`, `settled`, `part`, `last`. |
| `act` | An act (6.2), with `at`, `key`, `part` and `last` where given. |
| `check` | A check (6.5). |
| `watch` | A watch (6.8). |
| `unwatch` | Stops a watch: `{"watch": <its id>}`. |
| `scenes` | The scenes (6.9). Its object is empty. |
| `shape` | The shapes (6.9). Its object is empty. |

`id` is any JSON value the reader chooses. It names the request: its answer carries it back. A request with no `id` is answered too, but a reader cannot tell its answer from another's where answers may come in another order (section 5).

A binding passes the request's members to the server as they are: it adds none and drops none.

The `scenes` and `shape` answers may describe address templates with their parameter schemas, as in spec 6.9.
A read, act, check or watch uses the concrete address, such as `/orders/42`.

## 2. An answer

The answer is the protocol's own (spec section 6), a JSON object, with the request's `id` beside its members:

```json
{ "id": 1, "version": "v7", "tree": { … } }
{ "id": 2, "taken": true, "version": "v8" }
{ "id": 3, "ok": false, "sentence": "The arguments do not fit. step: This must be at least 1.", "code": "invalid", "issues": { "step": "This must be at least 1." } }
{ "id": 6, "scenes": [{ "name": "home", "address": "/" }] }
{ "id": 7, "shape": [ … ] }
```

A refusal is an answer like any other (spec 6.3), and is written as spec section 6 writes it.

A message that is not a request is answered with `error`, a sentence, and the `id` where it had one:

```json
{ "id": 9, "error": "A message names one request: read, act, check, watch, unwatch, scenes, shape." }
```

`error` is the binding's: a message it cannot read, a request that names none or more than one, or members of the wrong kind. It is never a refusal, which is the server's. A server that does not answer `watch`, `scenes` or `shape` answers them with `error`, which is how a reader learns that it does not.

## 3. A watch

A watch is named by its request's `id`, which it needs, and which no other watch of the same connection may have.

Its first answer carries the `id`, as any answer does. Each notice after it carries `watch` in place of `id`, the watch's id, beside a read's answer:

```json
{ "id": 4, "version": "v8", "tree": { "$": "group", "members": { "counter": { "$": "value", "value": 2 }, … } } }
{ "watch": 4, "version": "v9", "tree": { "$": "group", "members": { "counter": { "$": "value", "value": 5 }, … } } }
```

`{"unwatch": {"watch": 4}}` stops it, and is answered `{"stopped": true}`; an `unwatch` that names no watch of the connection is answered with `error`. Every watch of a connection stops when the connection ends.

A server MAY send a watch's notices for an act before it sends the act's answer, and the reference library does: a reader that holds the scene by its watch has it up to date when the act is answered.

A watch needs a transport that keeps a connection and lets the server send unasked. Over one that does not, such as HTTP (section 5.2), it is answered with `error`.

## 4. Who the seat is

Every message is made as one seat, which the transport decides: over a process's input and output, the one the process was started for; over HTTP, the one the request's credentials prove. A server MUST NOT take a seat from a member of a message. `scenes` and `shape` are the same for every seat (spec 6.9).

## 5. Transports

### 5.1 A process's input and output

Each message is one line of JSON text, in UTF-8, on the server's input; each answer and notice is one line on its output. Nothing else is written to the output; what a person should read goes to the error stream.

The server answers messages as they come, not one after another, so that a held read does not keep the next request waiting. Answers may therefore come in another order than their requests, and a reader matches them by `id`. A line that is not JSON is answered `{"error": "…"}`, with no `id`.

The connection is the process: it ends when the input ends, and every watch ends with it. A reader starts the server as a program and holds its input and output; no other reader can reach it. When the input ends, the server answers what it was asked and then ends. A read it holds for a change (`wait`, and no `settled`) it answers at once, as the scene stands (spec 6.1 lets it answer sooner): nobody is left to follow the scene, and the process ends without waiting out the time. A read with `settled` asks for what the scene comes to, as a program does that acts, asks and closes its input, and is held as ever: it is answered as soon as nothing more is coming (spec 6.1), and the process ends after.

A server that offers no watch answers `watch` with `error` (section 2). A reader then follows a scene as over HTTP: it reads it again with `since` and `wait`, and sends that read again each time it is answered.

### 5.2 HTTP

Each message is the body of a `POST` to the binding's path, and its answer the response's body, with `200` and `Content-Type: application/json`.

| | |
| --- | --- |
| A body that is not JSON | `400`, the body `{"error": "…"}` |
| Another method | `405`, with `Allow: POST` |
| Another path | not the binding's: the server answers it, `404` where nothing else does |

A request carries no connection beyond itself, so a watch is answered with `error`. A reader that follows a scene over HTTP reads it again, after its own acts and when it needs to, with `since` and `wait` where the server holds reads (spec 6.1).

Who the seat is comes from the request (section 4): a server makes it from its headers, a cookie or a token. A server MAY refuse a request before reading its message, as for a seat it cannot prove, with an HTTP status and a problem document (RFC 9457).

## 6. Not yet

- **A connection over the network,** such as a WebSocket, that would carry watches to a browser. None is written; a page follows a scene by reading it again.
- **Messages in a batch,** several requests in one message.
